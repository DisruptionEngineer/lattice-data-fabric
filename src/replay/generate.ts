// Synthetic traffic generator: produces a 5-working-day capture log (JSONL of
// CaptureEvent) with two principals and time-varying data, so the replay can
// measure call reduction and freshness end-to-end without a live vendor.

import { evalPredicate } from "../engine/ast.js";
import { project, rowBytes } from "../connectors/connector.js";
import type { JsonValue, Row } from "../types.js";
import type { CaptureEvent } from "./types.js";

const START = "2026-12-07T00:00:00Z";
const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;

interface Version {
  at: string;
  row: Row;
}

interface RecordDef {
  id: JsonValue;
  versions: Version[];
}

// Data changes (drive the freshness story):
const carolRegionChange = "2026-12-09T12:00:00Z"; // day 2: Carol APAC -> EMEA
const aliceEmailChange = "2026-12-10T09:00:00Z"; // day 3: Alice email change

const BASE = "2026-12-01T00:00:00Z";

function crm(): RecordDef[] {
  return [
    {
      id: 1,
      versions: [
        { at: BASE, row: { id: 1, name: "Alice Johnson", email: "alice@acme.com", region: "EMEA", updatedAt: BASE } },
        { at: aliceEmailChange, row: { id: 1, name: "Alice Johnson", email: "alice.new@acme.com", region: "EMEA", updatedAt: aliceEmailChange } },
      ],
    },
    { id: 2, versions: [{ at: BASE, row: { id: 2, name: "Bob Smith", email: "bob@globex.com", region: "NA", updatedAt: BASE } }] },
    {
      id: 3,
      versions: [
        { at: BASE, row: { id: 3, name: "Carol Wu", email: "carol@initech.com", region: "APAC", updatedAt: BASE } },
        { at: carolRegionChange, row: { id: 3, name: "Carol Wu", email: "carol@initech.com", region: "EMEA", updatedAt: carolRegionChange } },
      ],
    },
    { id: 4, versions: [{ at: BASE, row: { id: 4, name: "Dan Lee", email: "dan@hooli.com", region: "NA", updatedAt: BASE } }] },
    { id: 5, versions: [{ at: BASE, row: { id: 5, name: "Erin Patel", email: "erin@umbrella.com", region: "EMEA", updatedAt: BASE } }] },
    { id: 6, versions: [{ at: BASE, row: { id: 6, name: "Frank Ortiz", email: "frank@stark.com", region: "APAC", updatedAt: BASE } }] },
  ];
}

function billing(): RecordDef[] {
  const orders: Array<{ id: number; customer_id: number; amount: number; status: string }> = [
    { id: 101, customer_id: 1, amount: 1200, status: "paid" },
    { id: 102, customer_id: 1, amount: 45, status: "paid" },
    { id: 103, customer_id: 2, amount: 340, status: "pending" },
    { id: 104, customer_id: 3, amount: 1200, status: "paid" },
    { id: 105, customer_id: 3, amount: 89, status: "paid" },
    { id: 106, customer_id: 4, amount: 340, status: "refunded" },
    { id: 107, customer_id: 5, amount: 45, status: "paid" },
    { id: 108, customer_id: 2, amount: 1200, status: "paid" },
  ];
  return orders.map((o) => ({
    id: o.id,
    versions: [{ at: BASE, row: { id: o.id, customer_id: o.customer_id, amount: o.amount, status: o.status, updatedAt: BASE } }],
  }));
}

function snapshot(recs: RecordDef[], atMs: number): Row[] {
  const out: Row[] = [];
  for (const r of recs) {
    const vs = r.versions
      .filter((v) => Date.parse(v.at) <= atMs)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    if (vs.length > 0) out.push(vs[vs.length - 1].row);
  }
  return out;
}

interface Template {
  source: string;
  resource: string;
  fields: string[];
  predicate?: { kind: "cmp"; field: string; op: "="; value: string };
  ids?: JsonValue[];
  idsField?: string;
}

const TEMPLATES: Template[] = [
  { source: "crm", resource: "customers", fields: ["id", "name", "email", "region", "updatedAt"], predicate: { kind: "cmp", field: "region", op: "=", value: "EMEA" } },
  { source: "crm", resource: "customers", fields: ["id", "name", "email", "updatedAt"], ids: [1], idsField: "id" },
  { source: "billing", resource: "orders", fields: ["id", "customer_id", "amount", "status", "updatedAt"], predicate: { kind: "cmp", field: "status", op: "=", value: "paid" } },
];

interface EvSpec {
  d: number; // day index
  h: number; // hour (float)
  principal: string;
  tpl: number;
}

const SCHEDULE: EvSpec[] = [
  // Day 0: alice's agent bursts on the EMEA list; bob checks billing.
  { d: 0, h: 9.0, principal: "alice", tpl: 0 },
  { d: 0, h: 9.17, principal: "alice", tpl: 0 },
  { d: 0, h: 9.33, principal: "alice", tpl: 0 },
  { d: 0, h: 9.5, principal: "alice", tpl: 0 },
  { d: 0, h: 9.67, principal: "alice", tpl: 0 },
  { d: 0, h: 10.0, principal: "bob", tpl: 2 },
  // Day 1: bob lists EMEA once; alice looks up customer 1 and billing.
  { d: 1, h: 9.0, principal: "bob", tpl: 0 },
  { d: 1, h: 10.0, principal: "alice", tpl: 1 },
  { d: 1, h: 10.25, principal: "alice", tpl: 1 },
  { d: 1, h: 13.0, principal: "alice", tpl: 2 },
  // Day 2: Carol moves to EMEA at 12:00; alice's burst straddles the change.
  { d: 2, h: 11.83, principal: "alice", tpl: 0 },
  { d: 2, h: 11.92, principal: "alice", tpl: 0 },
  { d: 2, h: 12.08, principal: "alice", tpl: 0 },
  { d: 2, h: 12.17, principal: "alice", tpl: 0 },
  { d: 2, h: 12.25, principal: "alice", tpl: 0 },
  { d: 2, h: 12.5, principal: "bob", tpl: 0 },
  // Day 3: Alice's email changes at 09:00; her lookup burst straddles it.
  { d: 3, h: 8.83, principal: "alice", tpl: 1 },
  { d: 3, h: 8.92, principal: "alice", tpl: 1 },
  { d: 3, h: 9.08, principal: "alice", tpl: 1 },
  { d: 3, h: 9.17, principal: "alice", tpl: 1 },
  { d: 3, h: 10.0, principal: "alice", tpl: 0 },
  // Day 4: cold cache again; billing checks.
  { d: 4, h: 9.0, principal: "alice", tpl: 0 },
  { d: 4, h: 10.0, principal: "bob", tpl: 2 },
  { d: 4, h: 11.0, principal: "bob", tpl: 2 },
  { d: 4, h: 13.0, principal: "alice", tpl: 2 },
];

function atIso(d: number, h: number): string {
  return new Date(Date.parse(START) + d * DAY_MS + h * HOUR_MS).toISOString();
}

function maxUpdatedAt(rows: Row[]): string {
  let max = "";
  for (const r of rows) {
    const u = String(r.updatedAt ?? "");
    if (u > max) max = u;
  }
  return max;
}

export function generateTraffic(): CaptureEvent[] {
  const crmRecs = crm();
  const billingRecs = billing();
  const datasets: Record<string, RecordDef[]> = {
    customers: crmRecs,
    orders: billingRecs,
  };

  const events: CaptureEvent[] = [];

  for (const spec of SCHEDULE) {
    const tpl = TEMPLATES[spec.tpl];
    const at = atIso(spec.d, spec.h);
    const atMs = Date.parse(at);
    const recs = datasets[tpl.resource];

    let rows = snapshot(recs, atMs);
    if (tpl.ids && tpl.idsField) {
      const set = new Set(tpl.ids.map((v) => String(v)));
      rows = rows.filter((r) => set.has(String(r[tpl.idsField!])));
    }
    if (tpl.predicate) {
      rows = rows.filter((r) => evalPredicate(tpl.predicate!, r));
    }
    rows = project(rows, tpl.fields);

    const liveAsOf = maxUpdatedAt(rows) || at;
    events.push({
      at,
      principal: spec.principal,
      source: tpl.source,
      resource: tpl.resource,
      fields: tpl.fields,
      predicate: tpl.predicate,
      ids: tpl.ids,
      idsField: tpl.idsField,
      liveRows: rows,
      liveBytes: rowBytes(rows),
      liveApiCalls: tpl.source === "crm" ? 1 : 0,
      liveAsOf,
    });
  }

  return events.sort((a, b) => a.at.localeCompare(b.at));
}
