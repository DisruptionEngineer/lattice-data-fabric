// Recurring processes: daily usage snapshot, monthly metered billing, and alert
// notification. Started once when the HTTP server boots; every interval is
// unref'd so it never keeps the process alive.

import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Fabric } from "./fabric.js";
import { loadTenants } from "./tenants.js";
import { createStripeClient } from "./billing/stripe.js";
import { notifyWebhook, alertWebhookUrl } from "./notify.js";

const DAY = 24 * 3600 * 1000;

function usageFile(): string {
  return resolve(process.env.LATTICE_HOME ?? process.cwd(), "data", "usage.jsonl");
}

async function dailyUsageSnapshot(fabric: Fabric): Promise<void> {
  const s = fabric.savingsReport();
  appendFileSync(usageFile(), JSON.stringify({ at: new Date().toISOString(), ...s }) + "\n", "utf8");
}

async function monthlyBilling(): Promise<void> {
  const stripe = createStripeClient();
  for (const t of loadTenants()) {
    if (t.stripeSubscriptionItemId && t.usage) {
      await stripe.reportUsage(t.stripeSubscriptionItemId, t.usage.callsAvoided);
    }
  }
}

async function alertNotify(fabric: Fabric): Promise<void> {
  const url = alertWebhookUrl();
  if (!url) return;
  const { alerts, count } = await fabric.alerts();
  if (count === 0) return;
  await notifyWebhook(url, { service: "lattice-data-fabric", alerts, count, at: new Date().toISOString() });
}

export function startRecurring(fabric: Fabric): void {
  setInterval(() => void dailyUsageSnapshot(fabric), DAY).unref();
  setInterval(() => void alertNotify(fabric), 5 * 60 * 1000).unref();
  setInterval(() => void monthlyBilling(), 30 * DAY).unref();
  void dailyUsageSnapshot(fabric);
}
