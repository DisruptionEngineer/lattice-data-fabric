// Demo seed data. Three vendors, one deliberate duplicate copy:
//   - CRM (vendor SaaS)     : customers  — SOURCE OF TRUTH
//   - Billing (on-prem DB)  : orders + a stale `customer_snapshot` (the anti-pattern)
//   - Warehouse (CSV drop)  : products  — SOURCE OF TRUTH
//
// The `customer_snapshot` email for Alice is *intentionally stale*. The fabric
// resolves `customer` to the CRM, so the stale copy is never served.

import type { Row } from "../types.js";

export const customers: Row[] = [
  { id: 1, name: "Alice Johnson", email: "alice@acme.com", segment: "Enterprise", region: "EMEA", created_at: "2026-01-10" },
  { id: 2, name: "Bob Smith", email: "bob@globex.com", segment: "Mid-Market", region: "NA", created_at: "2026-02-03" },
  { id: 3, name: "Carol Wu", email: "carol@initech.com", segment: "Enterprise", region: "APAC", created_at: "2026-01-22" },
  { id: 4, name: "Dan Lee", email: "dan@hooli.com", segment: "SMB", region: "NA", created_at: "2026-03-11" },
  { id: 5, name: "Erin Patel", email: "erin@umbrella.com", segment: "Mid-Market", region: "EMEA", created_at: "2026-02-18" },
  { id: 6, name: "Frank Ortiz", email: "frank@stark.com", segment: "SMB", region: "APAC", created_at: "2026-03-30" },
];

export const orders: Row[] = [
  { id: 101, customer_id: 1, product_id: "p1", amount: 1200, status: "paid", created_at: "2026-04-01" },
  { id: 102, customer_id: 1, product_id: "p3", amount: 45, status: "paid", created_at: "2026-04-02" },
  { id: 103, customer_id: 2, product_id: "p2", amount: 340, status: "pending", created_at: "2026-04-03" },
  { id: 104, customer_id: 3, product_id: "p1", amount: 1200, status: "paid", created_at: "2026-04-03" },
  { id: 105, customer_id: 3, product_id: "p4", amount: 89, status: "paid", created_at: "2026-04-04" },
  { id: 106, customer_id: 4, product_id: "p2", amount: 340, status: "refunded", created_at: "2026-04-05" },
  { id: 107, customer_id: 5, product_id: "p3", amount: 45, status: "paid", created_at: "2026-04-06" },
  { id: 108, customer_id: 2, product_id: "p1", amount: 1200, status: "paid", created_at: "2026-04-07" },
];

/** Stale denormalized copy held inside the billing DB — NOT source of truth. */
export const customerSnapshot: Row[] = [
  { id: 1, name: "Alice Johnson", email: "alice.old@acme.com", region: "EMEA" },
  { id: 2, name: "Bob Smith", email: "bob@globex.com", region: "NA" },
  { id: 3, name: "Carol Wu", email: "carol@initech.com", region: "APAC" },
  { id: 4, name: "Dan Lee", email: "dan@hooli.com", region: "NA" },
  { id: 5, name: "Erin Patel", email: "erin@umbrella.com", region: "EMEA" },
  { id: 6, name: "Frank Ortiz", email: "frank@stark.com", region: "APAC" },
];

export function seedTables(): Map<string, Row[]> {
  const tables = new Map<string, Row[]>();
  tables.set("orders", orders);
  tables.set("customer_snapshot", customerSnapshot);
  return tables;
}
