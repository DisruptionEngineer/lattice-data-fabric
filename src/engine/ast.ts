// Query AST, predicate types, and the shared predicate evaluator.
// The predicate evaluator is reused by the relational connector, the mock
// vendor HTTP server, and the federation executor's residual filters, so a
// pushed-down filter is interpreted identically everywhere.

import type { JsonValue, Row } from "../types.js";

export type CmpOp = "=" | "!=" | "<" | ">" | "<=" | ">=";

export type Predicate =
  | { kind: "and"; operands: Predicate[] }
  | { kind: "or"; operands: Predicate[] }
  | { kind: "cmp"; field: string; op: CmpOp; value: JsonValue }
  | { kind: "in"; field: string; values: JsonValue[] }
  | { kind: "like"; field: string; pattern: string };

export interface QualifiedRef {
  entity: string;
  field: string;
}

export interface SelectItem {
  /** Raw text of the select item, possibly qualified ("customer.name") or not. */
  raw: string;
  /** Resolved entity alias (filled by the planner). */
  entity?: string;
  /** Resolved field name (filled by the planner). */
  field?: string;
}

export type JoinType = "inner" | "left";

export interface JoinSpec {
  type: JoinType;
  entity: string; // entity name written in the query
  alias: string; // qualifier used in the query (alias or entity name)
  left: QualifiedRef;
  right: QualifiedRef;
}

export interface QueryAst {
  select: SelectItem[];
  from: { entity: string; alias: string };
  joins: JoinSpec[];
  where?: Predicate;
  limit?: number;
}

// ---------------------------------------------------------------------------
// Predicate evaluation
// ---------------------------------------------------------------------------

function toComparable(v: JsonValue): string | number | boolean | null {
  return v as string | number | boolean | null;
}

function cmp(a: JsonValue, op: CmpOp, b: JsonValue): boolean {
  const av = toComparable(a);
  const bv = toComparable(b);
  switch (op) {
    case "=":
      return av === bv;
    case "!=":
      return av !== bv;
    case "<":
      return (av as number) < (bv as number);
    case ">":
      return (av as number) > (bv as number);
    case "<=":
      return (av as number) <= (bv as number);
    case ">=":
      return (av as number) >= (bv as number);
  }
}

function like(value: JsonValue, pattern: string): boolean {
  const s = String(value ?? "");
  const regex = new RegExp(
    "^" +
      pattern
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/%/g, ".*")
        .replace(/_/g, ".") +
      "$",
    "i"
  );
  return regex.test(s);
}

/** Evaluate a predicate against a single row. Field names are unqualified. */
export function evalPredicate(pred: Predicate, row: Row): boolean {
  switch (pred.kind) {
    case "and":
      return pred.operands.every((p) => evalPredicate(p, row));
    case "or":
      return pred.operands.some((p) => evalPredicate(p, row));
    case "cmp":
      return cmp(row[pred.field], pred.op, pred.value);
    case "in":
      return pred.values.some((v) => row[pred.field] === v);
    case "like":
      return like(row[pred.field], pred.pattern);
  }
}

/** All (unqualified) field names referenced by a predicate. */
export function predicateFields(pred: Predicate): Set<string> {
  const out = new Set<string>();
  const walk = (p: Predicate) => {
    switch (p.kind) {
      case "and":
      case "or":
        p.operands.forEach(walk);
        break;
      case "cmp":
        out.add(p.field);
        break;
      case "in":
        out.add(p.field);
        break;
      case "like":
        out.add(p.field);
        break;
    }
  };
  walk(pred);
  return out;
}
