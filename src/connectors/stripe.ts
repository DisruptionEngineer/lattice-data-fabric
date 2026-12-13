// Thin Stripe connector. List endpoint with `limit` and `starting_after`
// pagination, per-principal bearer, and asOf from `created` (epoch seconds).

import { evalPredicate } from "../engine/ast.js";
import type { Row, SourceSpec } from "../types.js";
import { project, rowBytes, type Connector, type Health, type QueryRequest, type QueryResult } from "./connector.js";
import { authHeaders, type TokenResolver } from "./rest.js";

function maxCreated(rows: Row[]): string {
  let max = 0;
  for (const r of rows) {
    const v = Number(r.created ?? r.updated ?? 0);
    if (Number.isFinite(v) && v > max) max = v;
  }
  return max > 0 ? new Date(max * 1000).toISOString() : "";
}

export class StripeConnector implements Connector {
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
    const base = `${this.spec.endpoint}/v1/${req.resource}?limit=100`;

    let startingAfter: string | undefined;
    let apiCalls = 0;
    const raw: Row[] = [];
    do {
      const url = startingAfter ? `${base}&starting_after=${startingAfter}` : base;
      const res = await fetch(url, { headers: authHeaders(this.spec, this.bearerToken(req.principal)) });
      if (!res.ok) throw new Error(`Stripe query -> HTTP ${res.status}`);
      apiCalls += 1;
      const body = (await res.json()) as { data?: Row[]; has_more?: boolean };
      const data = body.data ?? [];
      raw.push(...data.map((r) => ({ ...r })));
      startingAfter = data.length > 0 ? String(data[data.length - 1].id) : undefined;
      if (!body.has_more) break;
    } while (startingAfter);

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
      asOf: maxCreated(raw) || new Date().toISOString(),
      source: req.source,
      resource: req.resource,
    };
  }

  async health(): Promise<Health> {
    const started = Date.now();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      const res = await fetch(`${this.spec.endpoint}/v1/invoices?limit=1`, {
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
