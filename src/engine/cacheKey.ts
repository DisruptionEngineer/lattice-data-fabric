// Shared cache-key builder used by both the live executor and the offline
// replay harness, so the replay validates the exact same keying the gateway
// uses in production.
//
// Permission-scoped caching: the key includes the caller's permission scope
// (principal). In "shared" scope the principal is collapsed to a constant so
// the replay can measure the ceiling vs. the honest per-user number.

import type { JsonValue } from "../types.js";
import type { Predicate } from "./ast.js";

export type CacheScope = "per-user" | "shared";

export interface CacheKeyParts {
  source: string;
  resource: string;
  fields: string[];
  predicate?: Predicate;
  ids?: JsonValue[];
  idsField?: string;
}

export function makeCacheKey(parts: CacheKeyParts, principal: string, scope: CacheScope): string {
  const idsKey = parts.ids ? parts.ids.map((v) => String(v)).sort() : null;
  const scopeKey = scope === "shared" ? "__shared__" : principal;
  return JSON.stringify({
    v: 1,
    scope: scopeKey,
    source: parts.source,
    resource: parts.resource,
    fields: [...parts.fields].sort(),
    predicate: parts.predicate ?? null,
    ids: idsKey,
    idsField: parts.idsField,
  });
}
