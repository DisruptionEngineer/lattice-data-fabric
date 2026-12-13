// Replay harness types. A CaptureEvent is the ingestion contract: a team can
// export its agent tool-call / API-gateway logs and map them to this JSONL, or
// use the synthetic generator in generate.ts for a demo dataset.

import type { Predicate } from "../engine/ast.js";
import type { CacheScope } from "../engine/cacheKey.js";
import type { JsonValue, Row } from "../types.js";

export interface CaptureEvent {
  /** ISO timestamp of the source fetch. */
  at: string;
  /** Permission scope (user / role / sharing group). */
  principal: string;
  source: string;
  resource: string;
  /** Projected fields. */
  fields: string[];
  /** Pushed-down predicate (unqualified fields), if any. */
  predicate?: Predicate;
  /** Primary-key values fetched (join pushdown), if any. */
  ids?: JsonValue[];
  idsField?: string;
  /** The live answer recorded at capture time (ground truth for freshness). */
  liveRows: Row[];
  liveBytes: number;
  liveApiCalls: number;
  /** Source as-of time at capture (max updated-at of returned rows). */
  liveAsOf: string;
  /** False when the log had no response body / updated-at, so freshness can't be scored. */
  freshnessScored?: boolean;
}

export interface SourceModel {
  id: string;
  /** Freshness SLA in seconds; the cache TTL upper bound. */
  slaSeconds: number;
  cacheEligible: boolean;
  egressCostPerGiB: number;
  /** Cache to avoid quota/rate-limit even when egress is free. */
  quotaScarce: boolean;
  /** Billing/quota weight per call for the quota-weighted reduction metric. */
  weight: number;
  /** Billing model label: daily-allocation | rate-limit | per-call | on-prem. */
  billing: string;
  /** Max live calls per 24h rolling window (quota enforcement). */
  dailyLimit: number;
  /** Max live calls per second (token bucket). */
  rateLimitPerSec: number;
  /** Marginal USD per live API call (0 for throttling-only APIs). */
  costPerCall: number;
}

export interface SimulateOptions {
  scope: CacheScope;
  /** Override the per-source TTL (ms). Use Infinity to model a naive cache. */
  ttlOverrideMs?: number;
}

export interface SourceReport {
  source: string;
  billing: string;
  weight: number;
  events: number;
  hits: number;
  misses: number;
  weightedReduction: number;
}

export interface ReplayReport {
  scope: CacheScope;
  mode: "sla-aware" | "naive";
  totalEvents: number;
  cacheHits: number;
  cacheMisses: number;
  /** Hits / total (raw). */
  rawCallReduction: number;
  /** Σ(hit weight) / Σ(total weight). The number that counts toward the go bar. */
  weightedCallReduction: number;
  /** Cache answers served older than the source SLA (must be 0 for the go bar). */
  servedPastSla: number;
  /** Cache hits whose rows differed from the recorded live answer (drift). */
  mismatches: number;
  /** Mismatches that were also past SLA (data wrong AND too old). */
  breaches: number;
  /** Cache hits whose freshness could not be scored (log lacked response bodies). */
  freshnessUnscored: number;
  bySource: SourceReport[];
}
