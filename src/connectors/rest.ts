// Generic REST connector. Demonstrates querying a vendor SaaS over HTTP with
// zero-copy semantics: predicates, primary-key lists, and field projections are
// pushed down to the vendor so only the needed bytes cross the wire.

import type { Predicate } from "../engine/ast.js";
import type { JsonValue, Row, SourceSpec } from "../types.js";
import { project, rowBytes, type Connector, type Health, type QueryRequest, type QueryResult } from "./connector.js";
import { evalPredicate } from "../engine/ast.js";

export type TokenResolver = (source: string, principal: string) => string | undefined;

export function authHeaders(spec: SourceSpec, token?: string): Record<string, string> {
  const a = spec.auth as
    | { type: "bearer" | "header"; header?: string; secretValue?: string }
    | undefined;
  if (!a) return {};
  const secret = token ?? a.secretValue;
  if (a.type === "bearer" && secret) {
    return { Authorization: `Bearer ${secret}` };
  }
  if (a.type === "header" && a.header && secret) {
    return { [a.header]: secret };
  }
  return {};
}

export class RestConnector implements Connector {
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
    const url = new URL(`${this.spec.endpoint}/api/${req.resource}`);
    const started = Date.now();

    if (req.ids && req.ids.length > 0) {
      url.searchParams.set("ids", req.ids.map((v) => String(v)).join(","));
      url.searchParams.set("idsField", req.primaryKey ?? "id");
    }
    if (req.predicate) {
      url.searchParams.set("where", JSON.stringify(req.predicate));
    }
    if (req.fields.length > 0 && req.fields[0] !== "*") {
      url.searchParams.set("fields", req.fields.join(","));
    }
    if (req.limit) url.searchParams.set("limit", String(req.limit));

    const res = await fetch(url, { headers: authHeaders(this.spec, this.bearerToken(req.principal)) });
    if (!res.ok) {
      throw new Error(`REST ${url.toString()} -> HTTP ${res.status}`);
    }
    const body = (await res.json()) as Row[] | { data: Row[] };
    let rows: Row[] = Array.isArray(body) ? body : body.data ?? [];

    // Safety net: re-apply the predicate client-side (idempotent with pushdown).
    if (req.predicate) rows = rows.filter((r) => evalPredicate(req.predicate!, r));
    rows = project(rows, req.fields);
    if (req.limit) rows = rows.slice(0, req.limit);

    const latencyMs = Date.now() - started;
    return {
      rows,
      bytes: rowBytes(rows),
      apiCalls: 1,
      latencyMs,
      asOf: new Date().toISOString(),
      source: req.source,
      resource: req.resource,
    };
  }

  async health(): Promise<Health> {
    const started = Date.now();
    try {
      const url = `${this.spec.endpoint}/api/health`;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      const res = await fetch(url, {
        headers: authHeaders(this.spec, this.bearerToken()),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      const latencyMs = Date.now() - started;
      return res.ok
        ? { ok: true, latencyMs }
        : { ok: false, latencyMs, detail: `HTTP ${res.status}` };
    } catch (e) {
      return { ok: false, latencyMs: Date.now() - started, detail: String(e) };
    }
  }
}
