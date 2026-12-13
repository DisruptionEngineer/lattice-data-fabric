// Quota enforcement: a token-bucket rate limiter plus a 24-hour rolling daily
// budget and a priority reserve. This is what turns "keeps agents inside SaaS
// API quotas" from measurement into action — live calls are refused (with a
// clear reason + retry hint) when a source's budget is spent.

const DAY_MS = 24 * 3600 * 1000;

export interface QuotaBudget {
  /** Max live calls per 24-hour rolling window. */
  dailyLimit: number;
  /** Max calls per second (token bucket). */
  rateLimitPerSec: number;
  /** Principals still allowed to call when the daily budget is >= 90% spent. */
  priorityPrincipals?: Set<string>;
}

interface QuotaState {
  tokens: number;
  lastRefill: number;
  calls: number[]; // timestamps of live calls within the rolling 24h window
}

export interface QuotaDecision {
  ok: boolean;
  reason?: string;
  retryAfterMs?: number;
}

export class QuotaManager {
  private readonly budgets = new Map<string, QuotaBudget>();
  private readonly state = new Map<string, QuotaState>();

  setBudget(sourceId: string, budget: QuotaBudget): void {
    this.budgets.set(sourceId, budget);
    this.state.set(sourceId, {
      tokens: budget.rateLimitPerSec,
      lastRefill: Date.now(),
      calls: [],
    });
  }

  /** Check whether one live call is allowed. Consumes a token/call when allowed. */
  acquire(sourceId: string, principal: string): QuotaDecision {
    const budget = this.budgets.get(sourceId);
    if (!budget) return { ok: true }; // no budget configured → not enforced

    const s = this.state.get(sourceId)!;
    const now = Date.now();

    // Rolling 24h window (Salesforce-style sliding window).
    s.calls = s.calls.filter((t) => now - t < DAY_MS);

    // Daily budget.
    if (s.calls.length >= budget.dailyLimit) {
      const oldest = s.calls[0];
      return {
        ok: false,
        reason: "daily quota exhausted",
        retryAfterMs: DAY_MS - (now - oldest),
      };
    }

    // Priority reserve: near the limit, only priority principals proceed.
    if (
      budget.priorityPrincipals &&
      budget.priorityPrincipals.size > 0 &&
      s.calls.length >= budget.dailyLimit * 0.9 &&
      !budget.priorityPrincipals.has(principal)
    ) {
      return { ok: false, reason: "quota near limit; reserved for priority callers" };
    }

    // Rate limit (token bucket).
    const elapsedSec = (now - s.lastRefill) / 1000;
    s.tokens = Math.min(budget.rateLimitPerSec, s.tokens + elapsedSec * budget.rateLimitPerSec);
    s.lastRefill = now;
    if (s.tokens < 1) {
      return {
        ok: false,
        reason: "rate limited",
        retryAfterMs: Math.ceil(((1 - s.tokens) / budget.rateLimitPerSec) * 1000),
      };
    }
    s.tokens -= 1;
    s.calls.push(now);
    return { ok: true };
  }

  report(): Array<{
    source: string;
    dailyLimit: number;
    used24h: number;
    rateLimitPerSec: number;
    remaining: number;
  }> {
    const out: Array<{
      source: string;
      dailyLimit: number;
      used24h: number;
      rateLimitPerSec: number;
      remaining: number;
    }> = [];
    const now = Date.now();
    for (const [id, b] of this.budgets) {
      const s = this.state.get(id)!;
      s.calls = s.calls.filter((t) => now - t < DAY_MS);
      out.push({
        source: id,
        dailyLimit: b.dailyLimit,
        used24h: s.calls.length,
        rateLimitPerSec: b.rateLimitPerSec,
        remaining: Math.max(0, b.dailyLimit - s.calls.length),
      });
    }
    return out;
  }
}
