// Observability: per-source cost telemetry, cache accounting, lineage traces,
// and freshness (staleness) tracking against each entity's SLA.

import type { EntitySpec } from "./types.js";
import { estimateEgressCost } from "./cost.js";

interface SourceStats {
  queryCount: number;
  bytesTransferred: number;
  apiCalls: number;
  cacheHits: number;
  cacheMisses: number;
  lastQueryAt: number | null;
}

export interface LineageTrace {
  at: number;
  source: string;
  entity: string;
  resource: string;
  fields: string[];
  bytes: number;
  cacheHit: boolean;
  principal?: string;
}

interface FreshnessEntry {
  entity: string;
  source: string;
  lastSeenAt: number;
}

export class Observability {
  private readonly stats = new Map<string, SourceStats>();
  private readonly traces: LineageTrace[] = [];
  private readonly freshness = new Map<string, FreshnessEntry>();

  private source(id: string): SourceStats {
    let s = this.stats.get(id);
    if (!s) {
      s = {
        queryCount: 0,
        bytesTransferred: 0,
        apiCalls: 0,
        cacheHits: 0,
        cacheMisses: 0,
        lastQueryAt: null,
      };
      this.stats.set(id, s);
    }
    return s;
  }

  recordFetch(rec: {
    source: string;
    entity: string;
    resource: string;
    fields: string[];
    bytes: number;
    apiCalls: number;
    cacheHit: boolean;
    principal?: string;
  }): void {
    const s = this.source(rec.source);
    s.queryCount += 1;
    s.bytesTransferred += rec.bytes;
    s.apiCalls += rec.apiCalls;
    if (rec.cacheHit) s.cacheHits += 1;
    else s.cacheMisses += 1;
    s.lastQueryAt = Date.now();

    this.traces.push({
      at: Date.now(),
      source: rec.source,
      entity: rec.entity,
      resource: rec.resource,
      fields: rec.fields,
      bytes: rec.bytes,
      cacheHit: rec.cacheHit,
      principal: rec.principal,
    });
    if (this.traces.length > 500) this.traces.splice(0, this.traces.length - 500);

    this.freshness.set(rec.entity, {
      entity: rec.entity,
      source: rec.source,
      lastSeenAt: Date.now(),
    });
  }

  /** Full observability snapshot used by the cost_report / freshness tools. */
  snapshot(entities: EntitySpec[]): {
    bySource: Array<{
      source: string;
      queryCount: number;
      bytesTransferred: number;
      apiCalls: number;
      cacheHits: number;
      cacheMisses: number;
      estimatedEgressCost: number;
    }>;
    totals: {
      bytesTransferred: number;
      apiCalls: number;
      cacheHits: number;
      cacheMisses: number;
      estimatedEgressCost: number;
      cacheHitRate: number;
    };
    freshness: Array<{
      entity: string;
      source: string;
      lastSeenAt: number | null;
      freshnessSlaSeconds: number;
      status: "fresh" | "stale" | "unknown";
      ageSeconds: number | null;
    }>;
  } {
    const bySource = [...this.stats.entries()].map(([id, s]) => {
      const src = this.sourceEgress(id);
      return {
        source: id,
        queryCount: s.queryCount,
        bytesTransferred: s.bytesTransferred,
        apiCalls: s.apiCalls,
        cacheHits: s.cacheHits,
        cacheMisses: s.cacheMisses,
        estimatedEgressCost: estimateEgressCost(s.bytesTransferred, src),
      };
    });

    const totals = bySource.reduce(
      (acc, s) => ({
        bytesTransferred: acc.bytesTransferred + s.bytesTransferred,
        apiCalls: acc.apiCalls + s.apiCalls,
        cacheHits: acc.cacheHits + s.cacheHits,
        cacheMisses: acc.cacheMisses + s.cacheMisses,
        estimatedEgressCost: acc.estimatedEgressCost + s.estimatedEgressCost,
      }),
      { bytesTransferred: 0, apiCalls: 0, cacheHits: 0, cacheMisses: 0, estimatedEgressCost: 0 }
    );
    const totalResolved = totals.cacheHits + totals.cacheMisses;

    const freshness = entities.map((e) => {
      const f = this.freshness.get(e.name);
      const ageSeconds = f ? (Date.now() - f.lastSeenAt) / 1000 : null;
      let status: "fresh" | "stale" | "unknown" = "unknown";
      if (f) status = ageSeconds! <= e.freshnessSlaSeconds ? "fresh" : "stale";
      return {
        entity: e.name,
        source: f?.source ?? e.sourceOfTruth,
        lastSeenAt: f?.lastSeenAt ?? null,
        freshnessSlaSeconds: e.freshnessSlaSeconds,
        status,
        ageSeconds: ageSeconds ? Math.round(ageSeconds) : null,
      };
    });

    return {
      bySource,
      totals: {
        ...totals,
        cacheHitRate: totalResolved === 0 ? 0 : totals.cacheHits / totalResolved,
      },
      freshness,
    };
  }

  /** Recent lineage traces (most recent first). */
  recentTraces(entity?: string): LineageTrace[] {
    const t = this.traces.slice().reverse();
    return entity ? t.filter((x) => x.entity === entity) : t;
  }

  private egressById = new Map<string, number>();
  setEgress(sourceId: string, costPerGiB: number): void {
    this.egressById.set(sourceId, costPerGiB);
  }
  private sourceEgress(id: string): number {
    return this.egressById.get(id) ?? 0;
  }
}
