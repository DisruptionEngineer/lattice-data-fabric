// Embedded relational connector. Backs a local/on-prem database (in this demo,
// an in-memory table store). Local sources have zero egress cost, so the fabric
// queries them live and never caches them.

import { evalPredicate } from "../engine/ast.js";
import type { Row, SourceSpec } from "../types.js";
import { project, rowBytes, type Connector, type Health, type QueryRequest, type QueryResult } from "./connector.js";

export type TableSet = Map<string, Row[]>;

export class RelationalConnector implements Connector {
  constructor(
    readonly spec: SourceSpec,
    private readonly tables: TableSet
  ) {}

  async query(req: QueryRequest): Promise<QueryResult> {
    const started = Date.now();
    const table = this.tables.get(req.resource);
    if (!table) throw new Error(`relational source '${this.spec.id}' has no table '${req.resource}'`);

    let rows = table;
    if (req.ids && req.ids.length > 0 && req.primaryKey) {
      const ids = new Set(req.ids.map((v) => String(v)));
      rows = rows.filter((r) => ids.has(String(r[req.primaryKey!])));
    }
    if (req.predicate) rows = rows.filter((r) => evalPredicate(req.predicate!, r));
    rows = project(rows, req.fields);
    if (req.limit) rows = rows.slice(0, req.limit);

    const latencyMs = Date.now() - started;
    return {
      rows: rows.map((r) => ({ ...r })),
      bytes: rowBytes(rows),
      apiCalls: 0, // not a metered vendor API
      latencyMs,
      asOf: new Date().toISOString(),
      source: req.source,
      resource: req.resource,
    };
  }

  async health(): Promise<Health> {
    const started = Date.now();
    return { ok: true, latencyMs: Date.now() - started, detail: `${this.tables.size} tables` };
  }
}
