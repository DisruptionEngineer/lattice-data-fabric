// Thin HubSpot connector. CRM object list endpoint with properties projection
// and `after` pagination, per-principal OAuth bearer, and asOf from updatedAt.

import { evalPredicate } from "../engine/ast.js";
import type { Row, SourceSpec } from "../types.js";
import { project, rowBytes, type Connector, type Health, type QueryRequest, type QueryResult } from "./connector.js";
import { authHeaders, type TokenResolver } from "./rest.js";

function maxUpdated(rows: Row[]): string {
  let max = "";
  for (const r of rows) {
    const v = r.updatedAt ?? r.lastmodifieddate;
    if (typeof v === "string" && v > max) max = v;
  }
  return max;
}

export class HubspotConnector implements Connector {
  readonly spec: SourceSpec;
  private readonly getToken?: TokenResolver;

  constructor(spec: SourceSpec, getToken?: TokenResolver) {
    this.spec = spec;
    this.getToken = getToken;
  }

  private bearerToken(principal?: string): string | undefined {
    if (this.getToken && principal) {
      const t = this.getToken(this.spec.id, principal);
      if (t) return t;
    }
    return (this.spec.auth as { secretValue?: string } | undefined)?.secretValue;
  }

  async query(req: QueryRequest): Promise<QueryResult> {
    const started = Date.now();
    const base = `${this.spec.endpoint}/crm/v3/objects/${req.resource}?limit=100`;
    const props = req.fields.length > 0 && req.fields[0] !== "*" ? `&properties=${req.fields.join(",")}` : "";

    let after: string | undefined;
    let apiCalls = 0;
    const raw: Row[] = [];
    do {
      const url = after ? `${base}${props}&after=${after}` : `${base}${props}`;
      const res = await fetch(url, { headers: authHeaders(this.spec, this.bearerToken(req.principal)) });
      if (!res.ok) throw new Error(`HubSpot query -> HTTP ${res.status}`);
      apiCalls += 1;
      const body = (await res.json()) as { results?: Row[]; paging?: { next?: { after?: string } } };
      raw.push(...(body.results ?? []).map((r) => ({ ...r })));
      after = body.paging?.next?.after;
    } while (after);

    let rows = raw;
    if (req.ids && req.ids.length > 0 && req.primaryKey) {
      const set = new Set(req.ids.map((v) => String(v)));
      rows = rows.filter((r) => set.has(String(r[req.primaryKey!])));
    }
    if (req.predicate) rows = rows.filter((r) => evalPredicate(req.predicate!, r));
    rows = project(rows, req.fields);
    if (req.limit) rows = rows.slice(0, req.limit);

    return {
      rows,
      bytes: rowBytes(rows),
      apiCalls,
      latencyMs: Date.now() - started,
      asOf: maxUpdated(raw) || new Date().toISOString(),
      source: req.source,
      resource: req.resource,
    };
  }

  async health(): Promise<Health> {
    const started = Date.now();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      const res = await fetch(`${this.spec.endpoint}/crm/v3/objects/contacts?limit=1`, {
        headers: authHeaders(this.spec, this.bearerToken()),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      const latencyMs = Date.now() - started;
      return res.ok ? { ok: true, latencyMs } : { ok: false, latencyMs, detail: `HTTP ${res.status}` };
    } catch (e) {
      return { ok: false, latencyMs: Date.now() - started, detail: String(e) };
    }
  }
}
