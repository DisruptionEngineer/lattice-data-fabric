// Tenant registry: the control plane's account list. Each tenant maps to a
// pricing plan and, once billed, a Stripe customer + subscription.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export interface TenantUsage {
  callsAvoided: number;
  dollarsAvoided: number;
  reportedAt: string;
}

export interface Tenant {
  id: string;
  name: string;
  email?: string;
  plan: string;
  status: "active" | "suspended" | "pending";
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  stripeSubscriptionItemId?: string;
  usage?: TenantUsage;
  createdAt: string;
}

function tenantsPath(): string {
  return resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "tenants.json");
}

export function loadTenants(): Tenant[] {
  const file = tenantsPath();
  if (!existsSync(file)) return [];
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Tenant[];
  } catch {
    return [];
  }
}

export function saveTenants(tenants: Tenant[]): void {
  writeFileSync(tenantsPath(), JSON.stringify(tenants, null, 2) + "\n", "utf8");
}

export function upsertTenant(tenant: Tenant): Tenant[] {
  const tenants = loadTenants();
  const i = tenants.findIndex((t) => t.id === tenant.id);
  if (i >= 0) tenants[i] = tenant;
  else tenants.push(tenant);
  saveTenants(tenants);
  return tenants;
}
