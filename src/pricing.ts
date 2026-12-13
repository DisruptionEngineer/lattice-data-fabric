// Pricing: the commercial model wired to usage telemetry. Records the plan
// (flat pilot fee or share of measured savings) and computes the value the
// gateway delivered vs. what the customer pays — the number that justifies a
// pilot and converts it to a paid plan. Actual payment collection is a separate
// Stripe billing integration, gated on the customer's own Stripe account.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface PricingPlan {
  id: string;
  name: string;
  /** Flat monthly USD (e.g. pilot). */
  monthlyUsd?: number;
  /** Fraction of measured savings billed (e.g. 0.3 = 30%). */
  shareOfSavings?: number;
}

export interface PricingConfig {
  plans: PricingPlan[];
  activePlan: string;
}

const DEFAULT: PricingConfig = {
  plans: [
    { id: "pilot", name: "Pilot (30-day)", monthlyUsd: 500 },
    { id: "enterprise", name: "Enterprise (share of savings)", shareOfSavings: 0.3 },
  ],
  activePlan: "pilot",
};

export function loadPricing(): PricingConfig {
  const file = resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "pricing.json");
  if (!existsSync(file)) return DEFAULT;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as PricingConfig;
  } catch {
    return DEFAULT;
  }
}

export interface Bill {
  plan: string;
  planName: string;
  flatUsd: number;
  shareUsd: number;
  dueUsd: number;
  dollarsAvoided: number;
  callsAvoided: number;
  /** How many × the price the customer got back in avoided vendor cost. */
  valueMultiple: number | null;
}

export function computeBill(plan: PricingPlan, savings: { dollarsAvoided: number; callsAvoided: number }): Bill {
  const flat = plan.monthlyUsd ?? 0;
  const share = (plan.shareOfSavings ?? 0) * savings.dollarsAvoided;
  const due = flat > 0 || share > 0 ? Math.max(flat, share) : 0;
  return {
    plan: plan.id,
    planName: plan.name,
    flatUsd: flat,
    shareUsd: share,
    dueUsd: due,
    dollarsAvoided: savings.dollarsAvoided,
    callsAvoided: savings.callsAvoided,
    valueMultiple: due > 0 ? savings.dollarsAvoided / due : null,
  };
}
