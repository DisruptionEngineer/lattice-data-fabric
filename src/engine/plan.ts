// Query planner: turns a parsed SQL AST into a federated execution plan.
// Resolves each entity to its source of truth, decides which predicate leaves
// can be pushed down to which source, and records the join edges for the
// executor to perform the in-memory (zero-copy) join.

import type { Catalog } from "../catalog.js";
import type { EntitySpec, JsonValue } from "../types.js";
import type { JoinSpec, Predicate, QueryAst } from "./ast.js";

export class PlanError extends Error {}

export interface SourceFetch {
  source: string;
  entity: string;
  qualifier: string;
  resource: string;
  primaryKey: string;
  /** Unqualified fields needed from this entity (projection pushdown). */
  fields: string[];
  /** Pushed-down predicate (unqualified fields), if any. */
  predicate?: Predicate;
  /** Filled at runtime by the executor (join pushdown). */
  ids?: JsonValue[];
  idsField?: string;
  isDriver: boolean;
}

export interface ResolvedSelect {
  qualifier: string;
  entity: string;
  field: string;
  qualifiedKey: string;
  displayKey: string;
}

export interface JoinEdge {
  type: "inner" | "left";
  left: { qualifier: string; field: string };
  right: { qualifier: string; field: string };
}

export interface Plan {
  entities: string[];
  fetches: SourceFetch[];
  edges: JoinEdge[];
  residual?: Predicate;
  select: ResolvedSelect[];
  limit?: number;
}

interface Scope {
  qualifier: string;
  entity: string;
  fields: Set<string>;
}

export function planQuery(ast: QueryAst, catalog: Catalog): Plan {
  const scope: Scope[] = [];
  const addScope = (qualifier: string, entity: string) => {
    const spec = catalog.getEntity(entity);
    scope.push({
      qualifier,
      entity,
      fields: new Set(spec.fields.map((f) => f.name)),
    });
  };

  addScope(ast.from.alias, ast.from.entity);
  for (const j of ast.joins) addScope(j.alias, j.entity);

  const resolve = (raw: string): { qualifier: string; field: string } => {
    if (raw.includes(".")) {
      const [q, f] = raw.split(".");
      const found = scope.find((s) => s.qualifier === q);
      if (!found) throw new PlanError(`unknown table alias '${q}' in '${raw}'`);
      return { qualifier: q, field: f };
    }
    const matches = scope.filter((s) => s.fields.has(raw));
    if (matches.length === 0) throw new PlanError(`unknown field '${raw}'`);
    if (matches.length > 1) {
      const hint = matches.map((m) => `${m.qualifier}.${raw}`).join(" or ");
      throw new PlanError(`ambiguous field '${raw}' — qualify it (e.g. ${hint})`);
    }
    return { qualifier: matches[0].qualifier, field: raw };
  };

  // --- Resolve select items ---
  const select: ResolvedSelect[] = [];
  for (const item of ast.select) {
    if (item.raw === "*") {
      for (const s of scope) {
        const spec = catalog.getEntity(s.entity);
        for (const f of spec.fields) {
          select.push({
            qualifier: s.qualifier,
            entity: s.entity,
            field: f.name,
            qualifiedKey: `${s.qualifier}.${f.name}`,
            displayKey: `${s.qualifier}.${f.name}`,
          });
        }
      }
    } else {
      const r = resolve(item.raw);
      select.push({
        qualifier: r.qualifier,
        entity: scope.find((s) => s.qualifier === r.qualifier)!.entity,
        field: r.field,
        qualifiedKey: `${r.qualifier}.${r.field}`,
        displayKey: item.raw.includes(".") ? item.raw : r.field,
      });
    }
  }
  if (select.length === 0) throw new PlanError("SELECT produced no columns");

  // --- Resolve join edges (with left/right normalization) ---
  const existing = new Set<string>([ast.from.alias]);
  const edges: JoinEdge[] = [];
  for (const j of ast.joins) {
    let left = { qualifier: j.left.entity, field: j.left.field };
    let right = { qualifier: j.alias, field: j.right.field };
    // Allow `ON new.field = existing.field` by swapping to (existing -> new).
    if (!existing.has(left.qualifier) && existing.has(right.qualifier)) {
      const tmp = left;
      left = right;
      right = tmp;
    }
    if (!existing.has(left.qualifier)) {
      throw new PlanError(`JOIN '${j.alias}' ON '${j.left.entity}.${j.left.field}': left side must reference an already-joined table`);
    }
    existing.add(j.alias);
    edges.push({ type: j.type, left, right });
  }

  // --- Partition WHERE leaves for pushdown vs residual ---
  const driverQualifier = ast.from.alias;
  const innerQualifiers = new Set(edges.filter((e) => e.type === "inner").map((e) => e.right.qualifier));
  const pushed = new Map<string, Predicate[]>(); // qualifier -> leaf list
  const residualLeaves: Predicate[] = [];

  if (ast.where) {
    const flat = flattenAnd(ast.where);
    if (flat === null) {
      // OR present: keep the whole predicate as a post-join residual.
      residualLeaves.push(qualifyLeafFields(ast.where, resolve));
    } else {
      for (const leaf of flat) {
        const r = resolve(leafField(leaf));
        if (r.qualifier === driverQualifier || innerQualifiers.has(r.qualifier)) {
          const list = pushed.get(r.qualifier) ?? [];
          list.push(withField(leaf, r.field));
          pushed.set(r.qualifier, list);
        } else {
          residualLeaves.push(qualifyLeafFields(leaf, resolve));
        }
      }
    }
  }

  // --- Assemble fetches (driver first) ---
  const needed = new Map<string, Set<string>>();
  const addNeed = (qualifier: string, field: string) => {
    let s = needed.get(qualifier);
    if (!s) {
      s = new Set();
      needed.set(qualifier, s);
    }
    s.add(field);
  };

  for (const s of select) addNeed(s.qualifier, s.field);
  for (const e of edges) {
    addNeed(e.left.qualifier, e.left.field);
    addNeed(e.right.qualifier, e.right.field);
  }
  for (const [q, leaves] of pushed) {
    for (const leaf of leaves) addNeed(q, leafField(leaf));
  }

  const fetches: SourceFetch[] = [];
  const order: { qualifier: string; entity: string }[] = [
    { qualifier: ast.from.alias, entity: ast.from.entity },
    ...ast.joins.map((j) => ({ qualifier: j.alias, entity: j.entity })),
  ];

  for (const o of order) {
    const spec = catalog.getEntity(o.entity);
    const fields = [...(needed.get(o.qualifier) ?? new Set<string>())];
    fetches.push({
      source: spec.sourceOfTruth,
      entity: o.entity,
      qualifier: o.qualifier,
      resource: spec.resource,
      primaryKey: spec.primaryKey,
      fields,
      predicate: andOf(pushed.get(o.qualifier) ?? []),
      isDriver: o.qualifier === driverQualifier,
    });
  }

  const residual = andOf(residualLeaves);

  return {
    entities: order.map((o) => o.entity),
    fetches,
    edges,
    residual,
    select,
    limit: ast.limit,
  };
}

function leafField(leaf: Predicate): string {
  switch (leaf.kind) {
    case "cmp":
    case "in":
    case "like":
      return leaf.field;
    default:
      throw new PlanError("expected a leaf predicate");
  }
}

/** Replace a leaf's field name (used to strip the qualifier before pushdown). */
function withField(leaf: Predicate, field: string): Predicate {
  switch (leaf.kind) {
    case "cmp":
      return { ...leaf, field };
    case "in":
      return { ...leaf, field };
    case "like":
      return { ...leaf, field };
    default:
      throw new PlanError("expected a leaf predicate");
  }
}

/** Qualify every leaf field in a predicate to `qualifier.field`. */
function qualifyLeafFields(
  pred: Predicate,
  resolve: (raw: string) => { qualifier: string; field: string }
): Predicate {
  switch (pred.kind) {
    case "and":
      return { kind: "and", operands: pred.operands.map((p) => qualifyLeafFields(p, resolve)) };
    case "or":
      return { kind: "or", operands: pred.operands.map((p) => qualifyLeafFields(p, resolve)) };
    case "cmp": {
      const r = resolve(pred.field);
      return { ...pred, field: `${r.qualifier}.${r.field}` };
    }
    case "in": {
      const r = resolve(pred.field);
      return { ...pred, field: `${r.qualifier}.${r.field}` };
    }
    case "like": {
      const r = resolve(pred.field);
      return { ...pred, field: `${r.qualifier}.${r.field}` };
    }
  }
}

/** Flatten a pure-AND predicate into leaves; return null if an OR is present. */
function flattenAnd(pred: Predicate): Predicate[] | null {
  if (pred.kind === "or") return null;
  if (pred.kind === "and") {
    const out: Predicate[] = [];
    for (const c of pred.operands) {
      const f = flattenAnd(c);
      if (f === null) return null;
      out.push(...f);
    }
    return out;
  }
  return [pred];
}

function andOf(leaves: Predicate[]): Predicate | undefined {
  if (leaves.length === 0) return undefined;
  if (leaves.length === 1) return leaves[0];
  return { kind: "and", operands: leaves };
}
