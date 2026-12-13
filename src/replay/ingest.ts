// Log-ingestion adapters. Map a prospect's agent tool-call logs, API-gateway
// logs, or vendor API-usage logs into the CaptureEvent contract, applying two
// honesty rules:
//   1. Principal fallback — if a log has no user/role, each call becomes its own
//      principal (no cache sharing assumed), so the replay number stays honest.
//   2. Freshness ground truth — an event without response bodies or updated-at
//      is marked freshnessScored=false; it can measure call reduction but not
//      freshness, so it cannot pass the gate on its own.
//
// Real log shapes vary, so each mapper is deliberately permissive; adapt the
// field mapping per prospect once you see their actual export.

import type { JsonValue, Row } from "../types.js";
import type { Predicate } from "../engine/ast.js";
import { rowBytes } from "../connectors/connector.js";
import type { CaptureEvent } from "./types.js";

export interface RawLogEvent {
  // timestamps (any of these)
  at?: string;
  timestamp?: string | number;
  time?: string | number;
  // identity (any of these)
  principal?: string;
  user?: string;
  role?: string;
  // source
  source?: string;
  vendor?: string;
  host?: string;
  path?: string;
  resource?: string;
  object?: string;
  // query shape
  fields?: string[];
  predicate?: Predicate;
  ids?: JsonValue[];
  idsField?: string;
  // freshness ground truth
  rows?: Row[];
  response?: Row[] | { records?: Row[]; data?: Row[]; results?: Row[] };
  updatedAt?: string;
  asOf?: string;
  bytes?: number;
  apiCalls?: number;
}

function toIso(v: string | number | undefined): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v === "number") return new Date(v).toISOString();
  const n = Number(v);
  if (!Number.isNaN(n) && /^[0-9]+$/.test(v)) return new Date(n).toISOString();
  return new Date(v).toISOString();
}

function extractRows(raw: RawLogEvent): Row[] {
  if (Array.isArray(raw.rows)) return raw.rows;
  const r = raw.response;
  if (!r) return [];
  if (Array.isArray(r)) return r;
  if (Array.isArray(r.records)) return r.records;
  if (Array.isArray(r.data)) return r.data;
  if (Array.isArray(r.results)) return r.results;
  return [];
}

function maxUpdatedAt(rows: Row[]): string | undefined {
  let max: string | undefined;
  for (const r of rows) {
    const v = r.updatedAt ?? r.LastModifiedDate ?? r.lastModifiedDate;
    if (typeof v === "string" && (!max || v > max)) max = v;
  }
  return max;
}

let anonSeq = 0;

/** Normalize one raw log line into a CaptureEvent. */
export function normalizeToCaptureEvent(raw: RawLogEvent): CaptureEvent {
  const at = raw.at ?? toIso(raw.timestamp ?? raw.time) ?? new Date().toISOString();
  const principal = raw.principal ?? raw.user ?? raw.role ?? `__anon__:${anonSeq++}`;
  const rows = extractRows(raw);
  const liveAsOf = raw.asOf ?? raw.updatedAt ?? maxUpdatedAt(rows) ?? at;
  const freshnessScored = rows.length > 0 || raw.asOf !== undefined || raw.updatedAt !== undefined;

  return {
    at,
    principal,
    source: raw.source ?? raw.vendor ?? "unknown",
    resource: raw.resource ?? raw.object ?? raw.path ?? "unknown",
    fields: raw.fields ?? [],
    predicate: raw.predicate,
    ids: raw.ids,
    idsField: raw.idsField,
    liveRows: rows,
    liveBytes: raw.bytes ?? rowBytes(rows),
    liveApiCalls: raw.apiCalls ?? 1,
    liveAsOf,
    freshnessScored,
  };
}

function parseJsonl(text: string): unknown[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((x): x is unknown => x !== null);
}

/** Agent tool-call logs: each line already carries source/resource/query/rows. */
export function ingestAgentLogs(text: string): CaptureEvent[] {
  return parseJsonl(text).map((l) => normalizeToCaptureEvent(l as RawLogEvent));
}

const HOST_TO_SOURCE: Record<string, string> = {
  "api.hubspot.com": "hubspot",
  "api.stripe.com": "stripe",
  "mycompany.salesforce.com": "salesforce",
  "api.zendesk.com": "zendesk",
  "your-domain.atlassian.net": "jira",
};

/** API-gateway logs: {time, user, host, path, responseBody, bytes}. */
export function ingestGatewayLogs(text: string): CaptureEvent[] {
  return parseJsonl(text).map((l) => {
    const g = l as {
      time?: string | number;
      user?: string;
      host?: string;
      path?: string;
      responseBody?: Row[] | { records?: Row[]; data?: Row[] };
      bytes?: number;
    };
    const source = (g.host && HOST_TO_SOURCE[g.host]) ?? g.host ?? "unknown";
    const rows = Array.isArray(g.responseBody)
      ? g.responseBody
      : (g.responseBody as { records?: Row[]; data?: Row[] } | undefined)?.records ??
        (g.responseBody as { records?: Row[]; data?: Row[] } | undefined)?.data ??
        [];
    return normalizeToCaptureEvent({
      time: g.time,
      user: g.user,
      source,
      path: g.path,
      rows,
      bytes: g.bytes,
    });
  });
}

/** Vendor API-usage logs: {timestamp, principal, object, records, updatedAt}. */
export function ingestVendorLogs(text: string): CaptureEvent[] {
  return parseJsonl(text).map((l) => {
    const v = l as {
      timestamp?: string | number;
      principal?: string;
      vendor?: string;
      object?: string;
      records?: Row[];
      updatedAt?: string;
    };
    return normalizeToCaptureEvent({
      timestamp: v.timestamp,
      principal: v.principal,
      source: v.vendor ?? "unknown",
      object: v.object,
      rows: v.records,
      updatedAt: v.updatedAt,
    });
  });
}
