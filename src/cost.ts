// Cost model: the economic case for zero-copy. We only ever cache a copy when
// storing it is cheaper than re-fetching it from the vendor. Everything else
// streams straight from the source of truth.

const GIB = 1024 ** 3;
// Approximate amortized block-storage cost, USD per GiB per second.
const STORAGE_USD_PER_GIB_MONTH = 0.023;
const STORAGE_USD_PER_GIB_SECOND = STORAGE_USD_PER_GIB_MONTH / (30 * 24 * 3600);

export function estimateEgressCost(bytes: number, egressCostPerGiB: number): number {
  return (bytes / GIB) * egressCostPerGiB;
}

export function estimateStorageCost(bytes: number, ttlSeconds: number): number {
  return (bytes / GIB) * STORAGE_USD_PER_GIB_SECOND * ttlSeconds;
}

export interface CacheDecision {
  cache: boolean;
  reason: string;
}

/**
 * Decide whether to cache a result set.
 *
 * Rules (documented in docs/architecture.md):
 *  - Local/on-prem sources (egress cost 0) are never cached: live data is free
 *    and fresh, so a copy is pure waste.
 *  - A source ineligible for caching is never cached.
 *  - Otherwise cache when egress cost > 0, unless a fresh-enough entry already
 *    exists or the cache budget is exhausted (handled by the cache itself).
 *    `accessCount` raises the value of caching (more reuse = more savings).
 */
export function decideCache(opts: {
  egressCostPerGiB: number;
  cacheEligible: boolean;
  bytes: number;
  ttlSeconds: number;
  accessCount: number;
  /** True when a call is a scarce resource (quota/rate-limit) even if egress is free. */
  quotaScarce?: boolean;
}): CacheDecision {
  const { egressCostPerGiB, cacheEligible, bytes, ttlSeconds, accessCount } = opts;

  if (!cacheEligible) {
    return { cache: false, reason: "source marked cache-ineligible" };
  }
  if (opts.quotaScarce) {
    return { cache: true, reason: "quota/rate-limit scarce: a cached answer avoids a metered or throttled call" };
  }
  if (egressCostPerGiB <= 0) {
    return { cache: false, reason: "on-prem/local source: live query is free and freshest" };
  }

  const egress = estimateEgressCost(bytes, egressCostPerGiB);
  const storage = estimateStorageCost(bytes, ttlSeconds);
  const expectedAccesses = Math.max(1, accessCount + 1);

  if (egress * expectedAccesses > storage) {
    return {
      cache: true,
      reason: `egress $${egress.toExponential(2)}/fetch × ${expectedAccesses} accesses > storage $${storage.toExponential(2)}`,
    };
  }
  return { cache: false, reason: "storage exceeds projected egress savings" };
}
