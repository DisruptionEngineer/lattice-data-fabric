// Declarative connector: a generic engine that runs any API described by a spec
// (JSON in config/connectors/). A new source becomes a spec file, not a hand-written
// connector. Covers the common "list endpoint with query params" pattern:
// projection, primary-key pushdown, JSON-predicate pushdown, and cursor pagination.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { evalPredicate } from "../engine/ast.js";
import type { Row, SourceSpec } from "../types.js";
import { project, rowBytes, type Connector, type Health, type QueryRequest, type QueryResult } from "./connector.js";
import { authHeaders, type TokenResolver } from "./rest.js";

export interface DeclarativeResource {
  /** Path template, e.g. "/api/{resource}" or "/crm/v3/objects/{resource}". */
  listPath: string;
  /** Where rows live in the response: "array" (default) or a dot path, e.g. "results". */
  listEnvelope?: string;
  /** Query param for field projection, e.g. "fields" or "properties". */
  projectionParam?: string;
  /** Query param for the primary-key list, e.g. "ids". */
  idsParam?: string;
  /** Query param naming the ids field, e.g. "idsField". */
  idsFieldParam?: string;
  /** Query param carrying the pushed predicate as JSON, e.g. "where". */
  whereParam?: string;
  pagination?: {
    style: "none" | "cursor";
    limitParam?: string;
    cursorParam?: string;
    /** Dot path to the next cursor in the response, e.g. "paging.next.after". */
    nextField?: string;
  };
}

export interface DeclarativeSpec {
  id: string;
  label?: string;
  endpoint: string;
  auth?: { type: "bearer"; secretRef?: { kind: "env"; key: string } };
  resource: DeclarativeResource;
  primaryKey?: string;
  updatedAtField?: string;
  egressCostPerGiB?: number;
  cacheEligible?: boolean;
  quotaScarce?: boolean;
  latencyMs?: number;
}

function getPath(obj: unknown, dotPath?: string): unknown {
  if (!dotPath) return undefined;
  return dotPath
    .split(".")
    .reduce((acc: unknown, k: string) => (acc == null ? undefined : (acc as Record<string, unknown>)[k]), obj);
}

function extractRows(body: unknown, envelope?: string): Row[] {
  if (!envelope || envelope === "array") return Array.isArray(body) ? (body as Row[]) : [];
  const field = getPath(body, envelope);
  return Array.isArray(field) ? (field as Row[]) : [];
}

function maxOf(rows: Row[], field?: string): string {
  if (!field) return new Date().toISOString();
  let max = "";
  for (const r of rows) {
    const v = String(r[field] ?? "");
    if (v > max) max = v;
  }
  return max || new Date().toISOString();
}

export function loadDeclarativeSpec(id: string, dir?: string): DeclarativeSpec {
  const base = dir ?? process.env.LATTICE_CONNECTORS ?? resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "connectors");
  const file = resolve(base, `${id}.json`);
  if (!existsSync(file)) throw new Error(`no declarative connector spec for '${id}' (looked in ${file})`);
  return JSON.parse(readFileSync(file, "utf8")) as DeclarativeSpec;
}

export class DeclarativeConnector implements Connector {
  readonly spec: SourceSpec;
  private readonly getToken?: TokenResolver;
  private readonly dspec: DeclarativeSpec;

  constructor(dspec: DeclarativeSpec, getToken?: TokenResolver) {
    this.dspec = dspec;
    this.getToken = getToken;
    this.spec = {
      id: dspec.id,
      type: "rest",
      label: dspec.label ?? dspec.id,
      endpoint: dspec.endpoint,
      auth: dspec.auth as SourceSpec["auth"],
      egressCostPerGiB: dspec.egressCostPerGiB ?? 0.09,
      latencyMs: dspec.latencyMs ?? 30,
      cacheEligible: dspec.cacheEligible ?? true,
      quotaScarce: dspec.quotaScarce ?? false,
    };
  }

  private bearerToken(principal?: string): string | undefined {
    if (this.getToken && principal) {
      const t = this.getToken(this.dspec.id, principal);
      if (t) return t;
    }
    return (this.dspec.auth as { secretValue?: string } | undefined)?.secretValue;
  }

  async query(req: QueryRequest): Promise<QueryResult> {
    const started = Date.now();
    const r = this.dspec.resource;
    const pag = r.pagination;
    const base = new URL(r.listPath.replace("{resource}", req.resource), this.dspec.endpoint);

    if (req.limit) base.searchParams.set(pag?.limitParam ?? "limit", String(req.limit));
    if (req.fields.length > 0 && req.fields[0] !== "*" && r.projectionParam) {
      base.searchParams.set(r.projectionParam, req.fields.join(","));
    }
    if (req.ids && req.ids.length > 0 && r.idsParam) {
      base.searchParams.set(r.idsParam, req.ids.map((v) => String(v)).join(","));
      if (r.idsFieldParam) base.searchParams.set(r.idsFieldParam, req.primaryKey ?? this.dspec.primaryKey ?? "id");
    }
    if (req.predicate && r.whereParam) {
      base.searchParams.set(r.whereParam, JSON.stringify(req.predicate));
    }

    const raw: Row[] = [];
    let apiCalls = 0;
    let cursor: string | undefined;
    for (;;) {
      const url = new URL(base.toString());
      if (pag?.style === "cursor" && cursor) url.searchParams.set(pag.cursorParam ?? "after", cursor);
      const res = await fetch(url, { headers: authHeaders(this.spec, this.bearerToken(req.principal)) });
      if (!res.ok) throw new Error(`${this.dspec.id} query -> HTTP ${res.status}`);
      apiCalls += 1;
      const body = (await res.json()) as unknown;
      const rows = extractRows(body, r.listEnvelope);
      raw.push(...rows.map((x) => ({ ...x })));
      if (pag?.style === "cursor" && pag.nextField) {
        const next = getPath(body, pag.nextField);
        if (next != null) {
          cursor = String(next);
          continue;
        }
      }
      break;
    }

    let rows = raw;
    if (req.ids && req.ids.length > 0 && req.primaryKey) {
      const set = new Set(req.ids.map((v) => String(v)));
      rows = rows.filter((x) => set.has(String(x[req.primaryKey!])));
    }
    if (req.predicate) rows = rows.filter((x) => evalPredicate(req.predicate!, x));
    rows = project(rows, req.fields);
    if (req.limit) rows = rows.slice(0, req.limit);

    return {
      rows,
      bytes: rowBytes(rows),
      apiCalls,
      latencyMs: Date.now() - started,
      asOf: maxOf(raw, this.dspec.updatedAtField),
      source: req.source,
      resource: req.resource,
    };
  }

  async health(): Promise<Health> {
    const started = Date.now();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      const res = await fetch(this.dspec.endpoint, {
        headers: authHeaders(this.spec, this.bearerToken()),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      return { ok: res.status < 500, latencyMs: Date.now() - started, detail: `HTTP ${res.status}` };
    } catch (e) {
      return { ok: false, latencyMs: Date.now() - started, detail: String(e) };
    }
  }
}
