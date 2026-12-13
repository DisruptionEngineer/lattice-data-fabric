// Cost-aware cache. A copy is only ever kept when the economic model says it
// pays for itself; entries expire against the source freshness SLA and are
// evicted LRU-style when the source budget is exhausted.

import type { Row } from "./types.js";
import { decideCache } from "./cost.js";

export interface CacheEntry {
  rows: Row[];
  bytes: number;
  storedAt: number;
  ttlMs: number;
  sourceId: string;
  /** ISO timestamp of when this answer was fetched (source as-of). */
  asOf?: string;
  /** Principal whose permission scope this entry is keyed to. */
  principal?: string;
}

export interface CachePolicy {
  egressCostPerGiB: number;
  cacheEligible: boolean;
  ttlMs: number;
  maxCacheBytes: number;
  quotaScarce?: boolean;
}

export class CostAwareCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly accessCounts = new Map<string, number>();
  private bytesBySource = new Map<string, number>();
  private readonly policies = new Map<string, CachePolicy>();

  private hits = 0;
  private misses = 0;
  private bytesServedFromCache = 0;

  setPolicy(sourceId: string, policy: CachePolicy): void {
    this.policies.set(sourceId, policy);
  }

  private keyOf(parts: Record<string, unknown>): string {
    return JSON.stringify(parts, Object.keys(parts).sort());
  }

  shouldCache(sourceId: string, key: string, bytes: number): { cache: boolean; reason: string } {
    const policy = this.policies.get(sourceId);
    if (!policy) return { cache: false, reason: "no cache policy for source" };
    if (this.entries.has(key)) return { cache: false, reason: "already cached" };
    const accessCount = this.accessCounts.get(key) ?? 0;
    return decideCache({
      egressCostPerGiB: policy.egressCostPerGiB,
      cacheEligible: policy.cacheEligible,
      bytes,
      ttlSeconds: policy.ttlMs / 1000,
      accessCount,
      quotaScarce: policy.quotaScarce,
    });
  }

  get(key: string): CacheEntry | undefined {
    const e = this.entries.get(key);
    if (!e) {
      this.misses += 1;
      this.accessCounts.set(key, (this.accessCounts.get(key) ?? 0) + 1);
      return undefined;
    }
    if (Date.now() - e.storedAt > e.ttlMs) {
      this.evict(key);
      this.misses += 1;
      this.accessCounts.set(key, (this.accessCounts.get(key) ?? 0) + 1);
      return undefined;
    }
    // LRU: re-insert to move to the end.
    this.entries.delete(key);
    this.entries.set(key, e);
    this.hits += 1;
    this.bytesServedFromCache += e.bytes;
    return e;
  }

  set(key: string, entry: CacheEntry): void {
    const policy = this.policies.get(entry.sourceId);
    const maxBytes = policy?.maxCacheBytes ?? Infinity;

    // Evict expired + over-budget entries (oldest first) before inserting.
    const expired: string[] = [];
    for (const [k, e] of this.entries) {
      if (Date.now() - e.storedAt > e.ttlMs) expired.push(k);
    }
    for (const k of expired) this.evict(k);

    while (this.sourceBytes(entry.sourceId) + entry.bytes > maxBytes && this.entries.size > 0) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.evict(oldest);
    }

    this.entries.set(key, entry);
    this.bytesBySource.set(
      entry.sourceId,
      this.sourceBytes(entry.sourceId) + entry.bytes
    );
  }

  private sourceBytes(sourceId: string): number {
    return this.bytesBySource.get(sourceId) ?? 0;
  }

  private evict(key: string): void {
    const e = this.entries.get(key);
    if (!e) return;
    this.entries.delete(key);
    const remaining = this.sourceBytes(e.sourceId) - e.bytes;
    this.bytesBySource.set(e.sourceId, Math.max(0, remaining));
  }

  stats(): {
    entries: number;
    hits: number;
    misses: number;
    hitRate: number;
    bytesServedFromCache: number;
  } {
    const total = this.hits + this.misses;
    return {
      entries: this.entries.size,
      hits: this.hits,
      misses: this.misses,
      hitRate: total === 0 ? 0 : this.hits / total,
      bytesServedFromCache: this.bytesServedFromCache,
    };
  }

  /** Evict all entries for one principal (used on permission revocation). */
  flushByPrincipal(principal: string): number {
    let n = 0;
    for (const [key, e] of [...this.entries]) {
      if (e.principal === principal) {
        this.evict(key);
        n += 1;
      }
    }
    return n;
  }

  /** Evict all entries for one source. */
  flushBySource(sourceId: string): number {
    let n = 0;
    for (const [key, e] of [...this.entries]) {
      if (e.sourceId === sourceId) {
        this.evict(key);
        n += 1;
      }
    }
    return n;
  }
}
