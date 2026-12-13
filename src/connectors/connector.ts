// Connector contract. Each connector translates a *unified* QueryRequest into
// the vendor's native call and returns rows + transfer telemetry. Connectors
// never own durable storage; they stream from the source of truth.

import type { Predicate } from "../engine/ast.js";
import type { JsonValue, Row, SourceSpec } from "../types.js";

export interface QueryRequest {
  source: string;
  resource: string;
  /** Fields to project; ["*"] means all. */
  fields: string[];
  predicate?: Predicate;
  /** Primary-key values to fetch (join pushdown). */
  ids?: JsonValue[];
  primaryKey?: string;
  limit?: number;
  /** Caller identity, used by connectors for per-user OAuth passthrough. */
  principal?: string;
}

export interface QueryResult {
  rows: Row[];
  /** Bytes that crossed the wire (or were read from the file). */
  bytes: number;
  /** Metered vendor API calls (0 for local sources). */
  apiCalls: number;
  latencyMs: number;
  /** ISO timestamp the source answered (source-level as-of time). */
  asOf: string;
  source: string;
  resource: string;
}

export interface Health {
  ok: boolean;
  latencyMs: number;
  detail?: string;
}

export interface Connector {
  readonly spec: SourceSpec;
  query(req: QueryRequest): Promise<QueryResult>;
  health(): Promise<Health>;
}

export function rowBytes(rows: Row[]): number {
  let n = 0;
  for (const r of rows) n += Buffer.byteLength(JSON.stringify(r), "utf8");
  return n;
}

/** Project rows to a subset of fields. `["*"]` or `[]` means all fields. */
export function project(rows: Row[], fields: string[]): Row[] {
  if (fields.length === 0 || fields[0] === "*") return rows;
  const wanted = new Set(fields);
  return rows.map((r) => {
    const out: Row = {};
    for (const f of wanted) if (f in r) out[f] = r[f];
    return out;
  });
}
