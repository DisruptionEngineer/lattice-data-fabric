// Per-API billing model. This is the "count what the API actually charges or
// blocks" input for the replay: call weight (quota-weighted reduction) and the
// caching incentive (egress dollars vs. quota/rate-limit scarcity).
//
// The defaults are guesses until confirmed against a pilot's own contract.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SourceModel } from "./types.js";

function defaultPath(): string {
  return resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "billing.json");
}

const FALLBACK: SourceModel[] = [
  { id: "crm", slaSeconds: 3600, cacheEligible: true, egressCostPerGiB: 0.09, quotaScarce: true, weight: 1.0, billing: "daily-allocation", dailyLimit: 100000, rateLimitPerSec: 25, costPerCall: 0.001 },
  { id: "billing", slaSeconds: 86400, cacheEligible: false, egressCostPerGiB: 0, quotaScarce: false, weight: 0, billing: "on-prem", dailyLimit: 1000000, rateLimitPerSec: 1000, costPerCall: 0 },
];

export function loadBilling(path?: string): SourceModel[] {
  const file = path ?? process.env.LATTICE_BILLING ?? defaultPath();
  if (!existsSync(file)) return FALLBACK;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, Partial<SourceModel> & { id?: string }>;
    const models: SourceModel[] = Object.entries(raw).map(([id, m]) => ({
      id: m.id ?? id,
      slaSeconds: m.slaSeconds ?? 3600,
      cacheEligible: m.cacheEligible ?? true,
      egressCostPerGiB: m.egressCostPerGiB ?? 0,
      quotaScarce: m.quotaScarce ?? false,
      weight: m.weight ?? 1.0,
      billing: m.billing ?? "unknown",
      dailyLimit: m.dailyLimit ?? 100000,
      rateLimitPerSec: m.rateLimitPerSec ?? 25,
      costPerCall: m.costPerCall ?? 0,
    }));
    return models;
  } catch {
    return FALLBACK;
  }
}
