// Cache simulator for the offline replay. It uses the *exact* cache key builder
// and cost decision as the live gateway, then walks a captured traffic log in
// chronological order to measure:
//   - quota-weighted call reduction (per-user vs. shared scope),
//   - freshness (answers served older than the source SLA, and cached answers
//     that drifted from the recorded live answer).

import { decideCache } from "../cost.js";
import { makeCacheKey } from "../engine/cacheKey.js";
import type { Row } from "../types.js";
import type { CaptureEvent, ReplayReport, SimulateOptions, SourceModel, SourceReport } from "./types.js";

interface Entry {
  rows: Row[];
  storedAt: number;
  ttlMs: number;
}

function canonRow(r: Row): string {
  return JSON.stringify(r, Object.keys(r).sort());
}

function rowsEqual(a: Row[], b: Row[]): boolean {
  if (a.length !== b.length) return false;
  const ka = a.map(canonRow).sort();
  const kb = b.map(canonRow).sort();
  return ka.every((x, i) => x === kb[i]);
}

export function simulate(
  traffic: CaptureEvent[],
  sources: SourceModel[],
  opts: SimulateOptions
): ReplayReport {
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const cache = new Map<string, Entry>();

  const stats = new Map<string, { events: number; hits: number; weightedHits: number; weightedTotal: number }>();

  let hits = 0;
  let weightedHits = 0;
  let weightedTotal = 0;
  let servedPastSla = 0;
  let mismatches = 0;
  let breaches = 0;
  let freshnessUnscored = 0;
  let processed = 0;

  const sorted = [...traffic].sort((a, b) => a.at.localeCompare(b.at));

  for (const ev of sorted) {
    const src = sourceById.get(ev.source);
    if (!src) continue; // unknown source: skip (not part of the measurement)
    processed += 1;

    const key = makeCacheKey(
      {
        source: ev.source,
        resource: ev.resource,
        fields: ev.fields,
        predicate: ev.predicate,
        ids: ev.ids,
        idsField: ev.idsField,
      },
      ev.principal,
      opts.scope
    );

    const slaMs = src.slaSeconds * 1000;
    const ttlMs = opts.ttlOverrideMs ?? slaMs;
    const at = Date.parse(ev.at);

    const entry = cache.get(key);
    let hit = false;

    if (entry) {
      const ageMs = at - entry.storedAt;
      if (ageMs <= entry.ttlMs) {
        hit = true;
        if (ev.freshnessScored === false) {
          freshnessUnscored++;
        } else {
          if (ageMs > slaMs) servedPastSla++;
          if (!rowsEqual(entry.rows, ev.liveRows)) {
            mismatches++;
            if (ageMs > slaMs) breaches++;
          }
        }
      } else {
        cache.delete(key);
      }
    }

    let st = stats.get(ev.source);
    if (!st) {
      st = { events: 0, hits: 0, weightedHits: 0, weightedTotal: 0 };
      stats.set(ev.source, st);
    }
    st.events += 1;
    st.weightedTotal += src.weight;
    weightedTotal += src.weight;

    if (hit) {
      hits += 1;
      weightedHits += src.weight;
      st.hits += 1;
      st.weightedHits += src.weight;
    } else {
      const decision = decideCache({
        egressCostPerGiB: src.egressCostPerGiB,
        cacheEligible: src.cacheEligible,
        bytes: ev.liveBytes,
        ttlSeconds: slaMs / 1000, // cost model always uses the SLA window
        accessCount: 0,
        quotaScarce: src.quotaScarce,
      });
      if (decision.cache) {
        cache.set(key, { rows: ev.liveRows, storedAt: at, ttlMs });
      }
    }
  }

  const total = processed;
  const misses = total - hits;
  const bySource: SourceReport[] = [...stats.entries()]
    .map(([source, s]) => {
      const model = sourceById.get(source)!;
      return {
        source,
        billing: model.billing,
        weight: model.weight,
        events: s.events,
        hits: s.hits,
        misses: s.events - s.hits,
        weightedReduction: s.weightedTotal === 0 ? 0 : s.weightedHits / s.weightedTotal,
      };
    })
    .sort((a, b) => b.weight - a.weight || a.source.localeCompare(b.source));

  return {
    scope: opts.scope,
    mode: opts.ttlOverrideMs === undefined || opts.ttlOverrideMs === null ? "sla-aware" : "naive",
    totalEvents: total,
    cacheHits: hits,
    cacheMisses: misses,
    rawCallReduction: total === 0 ? 0 : hits / total,
    weightedCallReduction: weightedTotal === 0 ? 0 : weightedHits / weightedTotal,
    servedPastSla,
    mismatches,
    breaches,
    freshnessUnscored,
    bySource,
  };
}
