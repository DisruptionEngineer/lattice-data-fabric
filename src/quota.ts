// Quota enforcement: a token-bucket rate limiter plus a 24-hour rolling daily
// budget, a priority reserve, and per-principal fair-use accounting. Live calls
// are allowed, queued (rate limit: wait and retry) or shed (budget spent) with a
// clear reason + retry hint.

const DAY_MS = 24 * 3600 * 1000;

export interface QuotaBudget {
  /** Max live calls per 24-hour rolling window. */
  dailyLimit: number;
  /** Max calls per second (token bucket). */
  rateLimitPerSec: number;
  /** Principals still allowed to call when the daily budget is >= 90% spent. */
  priorityPrincipals?: Set<string>;
  /** Warn when one principal holds more than this fraction of the window's calls. */
  fairUseThreshold?: number;
}

interface QuotaState {
  tokens: number;
  lastRefill: number;
  calls: Array<{ t: number; principal: string }>; // live calls in the rolling window
}

export interface QuotaDecision {
  ok: boolean;
  reason?: string;
  retryAfterMs?: number;
  /** true = queueable (rate limit, wait + retry); false = shed (budget/reserve spent). */
  queueable?: boolean;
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
    s.calls = s.calls.filter((c) => now - c.t < DAY_MS);

    // Daily budget: shed (no point queuing; hours until a slot opens).
    if (s.calls.length >= budget.dailyLimit) {
      const oldest = s.calls[0].t;
      return {
        ok: false,
        reason: "daily quota exhausted",
        retryAfterMs: DAY_MS - (now - oldest),
        queueable: false,
      };
    }

    // Priority reserve: near the limit, only priority principals proceed.
    if (
      budget.priorityPrincipals &&
      budget.priorityPrincipals.size > 0 &&
      s.calls.length >= budget.dailyLimit * 0.9 &&
      !budget.priorityPrincipals.has(principal)
    ) {
      return { ok: false, reason: "quota near limit; reserved for priority callers", queueable: false };
    }

    // Rate limit (token bucket): queueable — the caller just waits a moment.
    const elapsedSec = (now - s.lastRefill) / 1000;
    s.tokens = Math.min(budget.rateLimitPerSec, s.tokens + elapsedSec * budget.rateLimitPerSec);
    s.lastRefill = now;
    if (s.tokens < 1) {
      return {
        ok: false,
        reason: "rate limited",
        retryAfterMs: Math.ceil(((1 - s.tokens) / budget.rateLimitPerSec) * 1000),
        queueable: true,
      };
    }
    s.tokens -= 1;
    s.calls.push({ t: now, principal });
    return { ok: true, queueable: true };
  }

  report(): Array<{
    source: string;
    dailyLimit: number;
    used24h: number;
    rateLimitPerSec: number;
    remaining: number;
    perPrincipal: Record<string, number>;
    hog?: { principal: string; share: number };
  }> {
    const out: Array<{
      source: string;
      dailyLimit: number;
      used24h: number;
      rateLimitPerSec: number;
      remaining: number;
      perPrincipal: Record<string, number>;
      hog?: { principal: string; share: number };
    }> = [];
    const now = Date.now();
    for (const [id, b] of this.budgets) {
      const s = this.state.get(id)!;
      s.calls = s.calls.filter((c) => now - c.t < DAY_MS);
      const perPrincipal: Record<string, number> = {};
      for (const c of s.calls) perPrincipal[c.principal] = (perPrincipal[c.principal] ?? 0) + 1;

      const threshold = b.fairUseThreshold ?? 0.5;
      let hog: { principal: string; share: number } | undefined;
      for (const [p, n] of Object.entries(perPrincipal)) {
        const share = s.calls.length > 0 ? n / s.calls.length : 0;
        if (share > threshold && (!hog || share > hog.share)) hog = { principal: p, share };
      }

      out.push({
        source: id,
        dailyLimit: b.dailyLimit,
        used24h: s.calls.length,
        rateLimitPerSec: b.rateLimitPerSec,
        remaining: Math.max(0, b.dailyLimit - s.calls.length),
        perPrincipal,
        hog,
      });
    }
    return out;
  }
}
