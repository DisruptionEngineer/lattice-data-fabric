// File connector: reads a vendor "file drop" (CSV) with zero-copy semantics.
// The file is parsed lazily once and queried in place; nothing is re-stored.

import { readFileSync, statSync } from "node:fs";
import { evalPredicate } from "../engine/ast.js";
import type { Row, SourceSpec } from "../types.js";
import { project, rowBytes, type Connector, type Health, type QueryRequest, type QueryResult } from "./connector.js";

/** Minimal RFC-4180-ish CSV parser (handles quoted fields, commas, newlines). */
export function parseCsv(text: string): Row[] {
  const rows: Row[] = [];
  const lines = splitCsvLines(text);
  if (lines.length === 0) return rows;
  const header = parseCsvLine(lines[0]);
  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    const row: Row = {};
    header.forEach((h, j) => {
      row[h] = coerce(values[j] ?? "");
    });
    rows.push(row);
  }
  return rows;
}

function splitCsvLines(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      inQuotes = !inQuotes;
      cur += c;
    } else if (c === "\n" && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function coerce(v: string): string | number | boolean {
  const t = v.trim();
  if (t === "true") return true;
  if (t === "false") return false;
  if (t !== "" && !Number.isNaN(Number(t))) return Number(t);
  return t;
}

export class FileConnector implements Connector {
  private rows: Row[] | null = null;

  constructor(readonly spec: SourceSpec) {}

  private load(): Row[] {
    if (this.rows) return this.rows;
    const path = this.spec.path;
    if (!path) throw new Error(`file source '${this.spec.id}' has no path`);
    this.rows = parseCsv(readFileSync(path, "utf8"));
    return this.rows;
  }

  async query(req: QueryRequest): Promise<QueryResult> {
    const started = Date.now();
    let rows = this.load();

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
      apiCalls: 0,
      latencyMs,
      asOf: statSync(this.spec.path!).mtime.toISOString(),
      source: req.source,
      resource: req.resource,
    };
  }

  async health(): Promise<Health> {
    const started = Date.now();
    try {
      const n = this.load().length;
      return { ok: true, latencyMs: Date.now() - started, detail: `${n} rows` };
    } catch (e) {
      return { ok: false, latencyMs: Date.now() - started, detail: String(e) };
    }
  }
}
