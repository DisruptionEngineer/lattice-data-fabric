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

// --- Agent tool-call logs (LangSmith / Langfuse / Helicone / OpenAI style) ---
// The most common "agent log" a prospect can actually export: one JSONL line per
// tool call, carrying {user_id, tool_name, tool_input, tool_output}. Source is
// inferred from the tool name and freshness from the output rows; when those are
// absent the event is marked freshness-unscored.

function inferSourceFromTool(tool: string): string {
  const t = tool.toLowerCase();
  if (/salesforce|sfdc|(^|[^a-z])sf([^a-z]|$)/.test(t)) return "salesforce";
  if (/hubspot|(^|[^a-z])hs([^a-z]|$)/.test(t)) return "hubspot";
  if (/stripe/.test(t)) return "stripe";
  if (/zendesk/.test(t)) return "zendesk";
  if (/jira|atlassian/.test(t)) return "jira";
  return "unknown";
}

function extractRowsFromAny(output: unknown): Row[] {
  if (Array.isArray(output)) return output as Row[];
  if (output && typeof output === "object") {
    const o = output as Record<string, unknown>;
    for (const k of ["rows", "records", "data", "results"]) {
      if (Array.isArray(o[k])) return o[k] as Row[];
    }
  }
  if (typeof output === "string") {
    try {
      return extractRowsFromAny(JSON.parse(output));
    } catch {
      /* not JSON */
    }
  }
  return [];
}

function extractSqlShape(sql: string): { resource?: string; fields?: string[] } {
  const from = /from\s+([a-zA-Z0-9_]+)/i.exec(sql);
  const fields = /select\s+(.+?)\s+from\s+/i.exec(sql)?.[1]
    ?.split(",")
    .map((f) => f.trim())
    .filter((f) => f && f !== "*");
  return from ? { resource: from[1].toLowerCase(), fields } : {};
}

function inferResourceAndFields(input: unknown): { resource: string; fields?: string[] } {
  if (typeof input === "string") {
    return { resource: extractSqlShape(input).resource ?? "unknown", fields: extractSqlShape(input).fields };
  }
  if (input && typeof input === "object") {
    const o = input as Record<string, unknown>;
    if (typeof o.sql === "string") {
      const s = extractSqlShape(o.sql);
      return { resource: s.resource ?? "unknown", fields: s.fields };
    }
    for (const k of ["resource", "object", "table"]) {
      if (typeof o[k] === "string") return { resource: o[k] };
    }
  }
  return { resource: "unknown" };
}

/** Map agent tool-call logs (observability-export shape) into CaptureEvents. */
export function ingestAgentToolCalls(text: string): CaptureEvent[] {
  return parseJsonl(text).map((l) => {
    const a = l as {
      timestamp?: string | number;
      time?: string | number;
      at?: string;
      user_id?: string;
      user?: string;
      principal?: string;
      run_user?: string;
      tool_name?: string;
      tool?: string;
      name?: string;
      function?: { name?: string; arguments?: string };
      input?: unknown;
      tool_input?: unknown;
      arguments?: unknown;
      output?: unknown;
      tool_output?: unknown;
      result?: unknown;
      asOf?: string;
      updatedAt?: string;
    };
    const tool = a.tool_name ?? a.tool ?? a.name ?? a.function?.name ?? "unknown";
    const input = a.input ?? a.tool_input ?? a.arguments ?? a.function?.arguments;
    const output = a.output ?? a.tool_output ?? a.result;
    const { resource, fields } = inferResourceAndFields(input);
    const principal = a.user_id ?? a.user ?? a.principal ?? a.run_user;
    return normalizeToCaptureEvent({
      timestamp: a.timestamp ?? a.time ?? a.at,
      principal,
      source: inferSourceFromTool(tool),
      resource,
      fields,
      rows: extractRowsFromAny(output),
      asOf: a.asOf ?? a.updatedAt,
    });
  });
}
