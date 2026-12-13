// Thin Salesforce connector. Demonstrates a vendor-specific SaaS connector:
// SOQL endpoint, OAuth bearer passthrough, primary-key (Id IN) and simple
// predicate pushdown, pagination via nextRecordsUrl, and asOf from
// LastModifiedDate. Field names are preserved in Salesforce's PascalCase.

import { evalPredicate } from "../engine/ast.js";
import type { Predicate } from "../engine/ast.js";
import type { Row, SourceSpec } from "../types.js";
import { project, rowBytes, type Connector, type Health, type QueryRequest, type QueryResult } from "./connector.js";
import { authHeaders, type TokenResolver } from "./rest.js";

function soqlLiteral(v: unknown): string {
  if (typeof v === "number") return String(v);
  const s = String(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  return `'${s}'`;
}

function predicateToSoql(p: Predicate): string | undefined {
  switch (p.kind) {
    case "cmp":
      if (p.op === "=") return `${p.field} = ${soqlLiteral(p.value)}`;
      if (p.op === "!=") return `${p.field} != ${soqlLiteral(p.value)}`;
      return undefined; // ranges not pushed in this thin adapter; client filters
    case "in":
      return `${p.field} IN (${p.values.map(soqlLiteral).join(",")})`;
    default:
      return undefined;
  }
}

function maxLastModified(rows: Row[]): string {
  let max = "";
  for (const r of rows) {
    const v = String(r.LastModifiedDate ?? r.lastModifiedDate ?? "");
    if (v > max) max = v;
  }
  return max;
}

export class SalesforceConnector implements Connector {
  readonly spec: SourceSpec;
  private readonly getToken?: TokenResolver;
  private readonly version = "v60.0";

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

  private buildSoql(req: QueryRequest): string {
    const fields =
      req.fields.length === 0 || req.fields[0] === "*" ? "Id, Name, Industry, BillingCountry, LastModifiedDate" : req.fields.join(", ");
    let soql = `SELECT ${fields} FROM ${req.resource}`;
    const where: string[] = [];
    if (req.ids && req.ids.length > 0) {
      where.push(`Id IN (${req.ids.map(soqlLiteral).join(",")})`);
    }
    if (req.predicate) {
      const p = predicateToSoql(req.predicate);
      if (p) where.push(p);
    }
    if (where.length > 0) soql += ` WHERE ${where.join(" AND ")}`;
    if (req.limit) soql += ` LIMIT ${req.limit}`;
    return soql;
  }

  async query(req: QueryRequest): Promise<QueryResult> {
    const started = Date.now();
    let url = `${this.spec.endpoint}/services/data/${this.version}/query?q=${encodeURIComponent(this.buildSoql(req))}`;
    let apiCalls = 0;
    const raw: Row[] = [];

    while (url) {
      const res = await fetch(url, { headers: authHeaders(this.spec, this.bearerToken(req.principal)) });
      if (!res.ok) throw new Error(`Salesforce query -> HTTP ${res.status}`);
      apiCalls += 1;
      const body = (await res.json()) as { records?: Row[]; nextRecordsUrl?: string | null };
      for (const r of body.records ?? []) raw.push({ ...r });
      url = body.nextRecordsUrl ? `${this.spec.endpoint}${body.nextRecordsUrl}` : "";
    }

    let rows = raw;
    if (req.predicate) rows = rows.filter((r) => evalPredicate(req.predicate!, r));
    rows = project(rows, req.fields);
    if (req.limit) rows = rows.slice(0, req.limit);

    const asOf = maxLastModified(raw) || new Date().toISOString();
    return {
      rows,
      bytes: rowBytes(rows),
      apiCalls,
      latencyMs: Date.now() - started,
      asOf,
      source: req.source,
      resource: req.resource,
    };
  }

  async health(): Promise<Health> {
    const started = Date.now();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      const res = await fetch(`${this.spec.endpoint}/services/data/${this.version}`, {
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
