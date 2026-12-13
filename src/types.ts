// Core domain types for the Lattice data fabric.

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

/** A single data row, keyed by field name. */
export type Row = Record<string, JsonValue>;

export interface SecretRef {
  kind: "env";
  key: string;
}

export type SourceType = "rest" | "relational" | "file" | "salesforce" | "hubspot" | "stripe" | "declarative";

export interface SourceSpec {
  id: string;
  type: SourceType;
  label: string;

  // REST connector
  endpoint?: string;
  auth?: {
    type: "bearer" | "header";
    secretRef?: SecretRef;
    header?: string;
  };

  // File connector
  path?: string;

  // Relational connector (which seeded dataset it backs)
  dataset?: string;

  // Cost / caching model
  /** USD per GiB of egress from this source (0 = local/on-prem, query live). */
  egressCostPerGiB: number;
  /** Typical round-trip latency in ms. */
  latencyMs: number;
  /** Whether this source is eligible for the cost-aware cache at all. */
  cacheEligible: boolean;
  /** Cache to avoid quota/rate-limit even when egress is free (e.g. Stripe). */
  quotaScarce?: boolean;
  /** Optional per-source cache budget in bytes. */
  maxCacheBytes?: number;
}

export interface ReplicaRef {
  source: string;
  resource: string;
  /** Why this replica exists (e.g. "denormalized-copy", "backup", "archive"). */
  role: string;
  note: string;
}

export type FieldType = "string" | "number" | "boolean" | "date" | "json";

export interface FieldSpec {
  name: string;
  type: FieldType;
  description?: string;
}

export interface EntitySpec {
  name: string;
  /** The single source of truth for this entity. */
  sourceOfTruth: string;
  /** Table / endpoint / file identifier within the owning source. */
  resource: string;
  primaryKey: string;
  fields: FieldSpec[];
  /** Max acceptable age of live data in seconds (freshness SLA). */
  freshnessSlaSeconds: number;
  /** Known duplicate copies that must NOT be treated as source of truth. */
  replicas?: ReplicaRef[];
}

export interface CatalogSpec {
  fabric: {
    name: string;
    description?: string;
    defaultCacheTtlSeconds: number;
  };
  sources: SourceSpec[];
  entities: EntitySpec[];
}
