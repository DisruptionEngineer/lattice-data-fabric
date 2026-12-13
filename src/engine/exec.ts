// Federation executor: runs each source fetch (through the cost-aware cache),
// performs the zero-copy in-memory join, applies residual filters, and projects
// the final result. No intermediate result is ever persisted.

import type { Connector, QueryResult } from "../connectors/connector.js";
import type { Row } from "../types.js";
import { evalPredicate } from "./ast.js";
import { estimateEgressCost } from "../cost.js";
import { makeCacheKey, type CacheScope } from "./cacheKey.js";
import type { CostAwareCache } from "../cache.js";
import type { Observability } from "../observability.js";
import type { QuotaManager } from "../quota.js";
import type { Plan, SourceFetch } from "./plan.js";
import type { CaptureEvent } from "../replay/types.js";

export interface ExecCtx {
  connectors: Map<string, Connector>;
  cache: CostAwareCache;
  observability: Observability;
  cacheTtlMs: number;
  egressPerGiB: Map<string, number>;
  /** Caller identity / permission scope used to key the cache. */
  principal: string;
  /** "per-user" keys the cache by principal; "shared" collapses it. */
  cacheScope: CacheScope;
  /** When false the cache is bypassed (capture mode + the replay baseline). */
  cacheEnabled: boolean;
  /** Optional capture sink: records each live fetch for offline replay. */
  capture?: (event: CaptureEvent) => void;
  /** Enforces per-source rate limits + daily budgets on live calls. */
  quota: QuotaManager;
}

export interface FetchTrace {
  entity: string;
  qualifier: string;
  source: string;
  resource: string;
  fields: string[];
  rowsFetched: number;
  bytes: number;
  apiCalls: number;
  latencyMs: number;
  cacheHit: boolean;
  cacheDecision: { cache: boolean; reason: string };
  asOf: string;
}

export interface ExecutedQuery {
  columns: string[];
  rows: Row[];
  rowCount: number;
  fetches: FetchTrace[];
  totalBytes: number;
  totalApiCalls: number;
  estimatedEgressCost: number;
  residualApplied: boolean;
  limitApplied: boolean;
}

function qualifyRows(rows: Row[], qualifier: string): Row[] {
  return rows.map((r) => {
    const out: Row = {};
    for (const [k, v] of Object.entries(r)) out[`${qualifier}.${k}`] = v;
    return out;
  });
}

export async function execute(plan: Plan, ctx: ExecCtx): Promise<ExecutedQuery> {
  const traces: FetchTrace[] = [];

  const runFetch = async (fetch: SourceFetch): Promise<{ rows: Row[]; trace: FetchTrace }> => {
    const key = makeCacheKey(
      {
        source: fetch.source,
        resource: fetch.resource,
        fields: fetch.fields,
        predicate: fetch.predicate,
        ids: fetch.ids,
        idsField: fetch.idsField ?? fetch.primaryKey,
      },
      ctx.principal,
      ctx.cacheScope
    );

    const cached = ctx.cacheEnabled ? ctx.cache.get(key) : undefined;
    if (cached) {
      ctx.observability.recordFetch({
        source: fetch.source,
        entity: fetch.entity,
        resource: fetch.resource,
        fields: fetch.fields,
        bytes: 0,
        apiCalls: 0,
        cacheHit: true,
        principal: ctx.principal,
      });
      const trace: FetchTrace = {
        entity: fetch.entity,
        qualifier: fetch.qualifier,
        source: fetch.source,
        resource: fetch.resource,
        fields: fetch.fields,
        rowsFetched: cached.rows.length,
        bytes: 0,
        apiCalls: 0,
        latencyMs: 0,
        cacheHit: true,
        cacheDecision: { cache: false, reason: "served from cache" },
        asOf: cached.asOf ?? new Date(cached.storedAt).toISOString(),
      };
      return { rows: cached.rows.map((r) => ({ ...r })), trace };
    }

    const connector: Connector | undefined = ctx.connectors.get(fetch.source);
    if (!connector) throw new Error(`no connector for source '${fetch.source}'`);

    const quotaDecision = ctx.quota.acquire(fetch.source, ctx.principal);
    if (!quotaDecision.ok) {
      // Queue short rate-limit waits (bounded wait + retry); shed budget exhaustion.
      const QUEUE_MAX_MS = 5000;
      if (quotaDecision.queueable && quotaDecision.retryAfterMs && quotaDecision.retryAfterMs <= QUEUE_MAX_MS) {
        await new Promise((r) => setTimeout(r, quotaDecision.retryAfterMs));
        const retried = ctx.quota.acquire(fetch.source, ctx.principal);
        if (!retried.ok) {
          throw new Error(
            `quota refused for '${fetch.source}': ${retried.reason}` +
              (retried.retryAfterMs ? ` (retry in ${Math.round(retried.retryAfterMs / 1000)}s)` : "")
          );
        }
      } else {
        throw new Error(
          `quota refused for '${fetch.source}': ${quotaDecision.reason}` +
            (quotaDecision.retryAfterMs ? ` (retry in ${Math.round(quotaDecision.retryAfterMs / 1000)}s)` : "")
        );
      }
    }

    const result: QueryResult = await connector.query({
      source: fetch.source,
      resource: fetch.resource,
      fields: fetch.fields,
      predicate: fetch.predicate,
      ids: fetch.ids,
      primaryKey: fetch.idsField ?? fetch.primaryKey,
      principal: ctx.principal,
    });

    ctx.observability.recordFetch({
      source: fetch.source,
      entity: fetch.entity,
      resource: fetch.resource,
      fields: fetch.fields,
      bytes: result.bytes,
      apiCalls: result.apiCalls,
      cacheHit: false,
      principal: ctx.principal,
    });

    ctx.capture?.({
      at: new Date().toISOString(),
      principal: ctx.principal,
      source: fetch.source,
      resource: fetch.resource,
      fields: fetch.fields,
      predicate: fetch.predicate,
      ids: fetch.ids,
      idsField: fetch.idsField ?? fetch.primaryKey,
      liveRows: result.rows,
      liveBytes: result.bytes,
      liveApiCalls: result.apiCalls,
      liveAsOf: result.asOf,
    });

    const decision = ctx.cacheEnabled
      ? ctx.cache.shouldCache(fetch.source, key, result.bytes)
      : { cache: false, reason: "cache disabled" };
    if (decision.cache) {
      ctx.cache.set(key, {
        rows: result.rows,
        bytes: result.bytes,
        storedAt: Date.now(),
        ttlMs: ctx.cacheTtlMs,
        sourceId: fetch.source,
        asOf: result.asOf,
        principal: ctx.principal,
      });
    }

    const trace: FetchTrace = {
      entity: fetch.entity,
      qualifier: fetch.qualifier,
      source: fetch.source,
      resource: fetch.resource,
      fields: fetch.fields,
      rowsFetched: result.rows.length,
      bytes: result.bytes,
      apiCalls: result.apiCalls,
      latencyMs: result.latencyMs,
      cacheHit: false,
      cacheDecision: decision,
      asOf: result.asOf,
    };
    return { rows: result.rows, trace };
  };

  // 1. Fetch the driver entity.
  const driver = plan.fetches[0];
  const driverRes = await runFetch(driver);
  traces.push(driverRes.trace);
  let combined = qualifyRows(driverRes.rows, driver.qualifier);

  // 2. Fetch and join each subsequent entity (join-key pushdown).
  for (let i = 1; i < plan.fetches.length; i++) {
    const edge = plan.edges[i - 1];
    const right = plan.fetches[i];

    const leftKey = `${edge.left.qualifier}.${edge.left.field}`;
    const rightKey = `${edge.right.qualifier}.${edge.right.field}`;

    const ids = Array.from(new Set(combined.map((r) => String(r[leftKey] ?? ""))));
    right.ids = ids;
    right.idsField = edge.right.field;

    const rightRes = await runFetch(right);
    traces.push(rightRes.trace);
    const rightRows = qualifyRows(rightRes.rows, right.qualifier);

    const index = new Map<string, Row[]>();
    for (const rr of rightRows) {
      const k = String(rr[rightKey] ?? "");
      const list = index.get(k) ?? [];
      list.push(rr);
      index.set(k, list);
    }

    const next: Row[] = [];
    for (const l of combined) {
      const lk = String(l[leftKey] ?? "");
      const matches = index.get(lk) ?? [];
      if (matches.length === 0) {
        if (edge.type === "left") {
          next.push({ ...l, ...nullRow(right.qualifier, right.fields) });
        }
        // inner join: drop the left row
      } else {
        for (const m of matches) next.push({ ...l, ...m });
      }
    }
    combined = next;
  }

  // 3. Residual (post-join) filter.
  let residualApplied = false;
  if (plan.residual) {
    const before = combined.length;
    combined = combined.filter((r) => evalPredicate(plan.residual!, r));
    residualApplied = combined.length !== before;
  }

  // 4. Project and limit.
  let rows = combined.map((r) => {
    const out: Row = {};
    for (const s of plan.select) out[s.displayKey] = r[s.qualifiedKey];
    return out;
  });
  let limitApplied = false;
  if (plan.limit !== undefined && rows.length > plan.limit) {
    rows = rows.slice(0, plan.limit);
    limitApplied = true;
  }

  const totalBytes = traces.reduce((a, t) => a + t.bytes, 0);
  const totalApiCalls = traces.reduce((a, t) => a + t.apiCalls, 0);
  const estimatedEgressCost = traces.reduce((a, t) => {
    return a + estimateEgressCost(t.bytes, ctx.egressPerGiB.get(t.source) ?? 0);
  }, 0);

  return {
    columns: plan.select.map((s) => s.displayKey),
    rows,
    rowCount: rows.length,
    fetches: traces,
    totalBytes,
    totalApiCalls,
    estimatedEgressCost,
    residualApplied,
    limitApplied,
  };
}

function nullRow(qualifier: string, fields: string[]): Row {
  const out: Row = {};
  for (const f of fields) out[`${qualifier}.${f}`] = null;
  return out;
}
