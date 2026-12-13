# Lattice — Architecture & Design

**Zero-copy data fabric: a metadata-driven control plane that queries vendor
data in place, eliminating duplicate storage and the cost of copying vendor data
to your own infrastructure.**

---

## 1. Problem

Organizations pay a hidden tax: they *copy* vendor data into their own
warehouses, lakes, or ODS layers to make it queryable. That tax shows up as:

- **Storage cost** — the same customer record exists in the CRM, the warehouse,
  and a billing snapshot, and you pay to store all three.
- **Egress + pipeline cost** — moving vendor data on-prem costs money *and* adds
  latency and failure modes.
- **Drift** — copies go stale, and nobody is sure which one is correct. "Source
  of truth" becomes folklore instead of a fact.

The root cause is architectural: we conflate **owning the data** with
**knowing about the data**. Lattice separates the two.

> **Thesis: the durable asset is metadata — where data lives, who owns it, its
> schema, freshness, and cost — not the bytes themselves.**

## 2. Principles

1. **Zero-copy by default.** Data streams vendor → requester. The fabric never
   lands results in its own durable store.
2. **Single source of truth, declared.** Every entity names exactly one owning
   source; duplicate copies are *registered* as replicas and explicitly ignored.
3. **Push down, don't pull up.** Predicates, projections, and join keys are
   translated into the vendor's native call so only needed bytes cross the wire.
4. **Copy only when it pays for itself.** The sole place a copy is allowed is a
   cost-aware cache governed by an economic model, never by "just in case".
5. **Provenance is a first-class output.** Every query returns where each column
   came from, so trust is visible instead of assumed.

## 3. Layered architecture

```
                        ┌────────────────────────────────────────────┐
    MCP client / agent  │  catalog · source_of_truth · query ·        │
    (DSH, Claude, app)  │  freshness · lineage · cost_report · health │
                        └──────────────────┬─────────────────────────┘
                                           │ MCP over stdio (JSON-RPC)
                        ┌──────────────────▼─────────────────────────┐
                        │            Federation engine               │
                        │   SQL parser → planner → executor (join)   │
                        └──────┬──────────────┬──────────────┬───────┘
                               │              │              │
                        ┌──────▼─────┐ ┌──────▼─────┐ ┌──────▼─────┐
                        │  REST      │ │ relational │ │  file      │
                        │  connector │ │ connector  │ │ connector  │
                        └──────┬─────┘ └──────┬─────┘ └──────┬─────┘
                               │              │              │
                     ┌─────────▼──┐   ┌───────▼─────┐  ┌─────▼──────────┐
                     │ Vendor SaaS│   │ on-prem DB  │  │ vendor file    │
                     │  (HTTP)    │   │ (live)      │  │ drop (CSV)     │
                     └────────────┘   └─────────────┘  └────────────────┘
                               ▲
                     ┌─────────┴──────────┐
                     │ Source-of-truth    │  (the control plane — metadata
                     │ registry (catalog) │   only, holds NO business data)
                     └────────────────────┘
```

The registry is the only thing Lattice "owns" — a JSON file of metadata. All
business data stays with the vendors.

## 4. The source-of-truth registry

The catalog (`config/catalog.json`) is a declarative specification:

- **sources** — each vendor/system, its connector type, endpoint, cost model
  (`egressCostPerGiB`, latency), cache eligibility, and a *secret reference*
  (never the secret itself).
- **entities** — each business object (`customer`, `order`, `product`), its
  `sourceOfTruth`, primary key, fields, freshness SLA, and — crucially — its
  `replicas`.

The `replicas` list is the heart of the idea. Example:

```json
{
  "name": "customer",
  "sourceOfTruth": "crm",
  "resource": "customers",
  "replicas": [
    {
      "source": "billing",
      "resource": "customer_snapshot",
      "role": "denormalized-copy",
      "note": "Stale ETL copy (email drift). Never source of truth."
    }
  ]
}
```

This turns "which copy is right?" from a tribal-knowledge question into a
machine-checkable fact. Queries resolve to `crm`; the `billing.customer_snapshot`
is never read, and `source_of_truth`/`lineage` surface *why*.

## 5. Query lifecycle

For the query:

```sql
SELECT customer.name, order.amount
FROM order
JOIN customer ON order.customer_id = customer.id
WHERE order.status = 'paid'
```

1. **Parse** — a small recursive-descent parser produces an AST.
2. **Plan** — each entity resolves to its source of truth; the planner:
   - picks the `FROM` entity as the driver,
   - pushes `order.status = 'paid'` down to the billing source,
   - splits the `WHERE` leaf list per entity (qualified fields are normalized to
     each source's unqualified field names),
   - records the join edge for join-key pushdown.
3. **Execute** — the executor:
   - fetches the driver (billing `orders` where `status='paid'`),
   - collects distinct `customer_id` values and fetches only those customers from
     the CRM by primary key (`ids=…&idsField=id`),
   - joins in memory (zero-copy), applies any residual filter, projects, limits.
4. **Observe** — every fetch records bytes, API calls, latency, cache hit/miss,
   and lineage; the result returns per-column provenance and a cost line.

Pushdown means a 6-row answer never pulls the full CRM table: it pulls exactly
the 4 customers referenced by the paid orders.

## 6. The cost-aware cache

A copy is only worth keeping when storing it costs less than re-fetching it.

| Source kind | Policy |
| --- | --- |
| Local / on-prem (`egressCostPerGiB = 0`) | **Never cache** — live is free and freshest. |
| `cacheEligible = false` | Never cache (policy override). |
| SaaS with egress > 0 | Cache if `egress × expected accesses > storage`. |

The decision function (`src/cost.ts`) compares:

- **Egress cost** ≈ `bytes × egressCostPerGiB`, and
- **Storage cost** ≈ `bytes × amortized block-storage rate × TTL`,

scaled by expected accesses. Entries expire against the TTL (default 300s, tied
to freshness SLAs) and are evicted LRU-style within a per-source byte budget.
The cache reports hit rate and bytes-served, feeding `cost_report`.

> In this prototype the cache is in-process. Production would back it with a
> shared cache (Redis, or a local SSD cache) and per-tenant budget accounting —
> the *decision model* is unchanged.

## 7. Observability & governance

- **Lineage** — every fetch records `entity → source → resource`, fields, bytes,
  and whether it was served from cache. `lineage` exposes it per entity/field.
- **Freshness** — each entity tracks `lastSeenAt` against its SLA
  (`freshnessSlaSeconds`) and reports `fresh | stale | unknown`.
- **Cost** — bytes moved, metered vendor API calls, estimated egress cost, and
  cache hit rate, aggregated per source and in total.

**Security & governance (design intent, partially implemented in the demo):**

- **Secret references** — config holds `{ kind: "env", key: "CRM_API_KEY" }`;
  the value is injected at query time and never persisted in the catalog.
- **Unified access control** — one RBAC layer over all sources, instead of N
  per-vendor consoles.
- **Residency** — because the fabric routes rather than stores, data can stay in
  the vendor's region; policy can block cross-region joins.
- **Audit** — lineage is the audit trail: who queried what, from where, at what
  cost.

## 8. MCP interface

The server implements the MCP stdio transport directly (newline-delimited
JSON-RPC 2.0 over stdin/stdout) with zero runtime dependencies. It handles
`initialize`, `ping`, `tools/list`, `tools/call`, and empty `resources`/`prompts`
lists, and returns the seven tools documented in the README. The `query` tool
returns a structured result (columns, rows, plan, provenance, cost, cache)
rather than bare text, so a driving agent can reason over provenance and cost.

## 9. Trade-offs & production path

What this prototype intentionally simplifies, and the production replacement:

| Prototype | Production |
| --- | --- |
| In-memory embedded table store | Real drivers (Postgres/MySQL, `better-sqlite3`, ODBC/JDBC, ClickHouse) |
| Mock SaaS + loopback HTTP | Real vendor APIs (OAuth, pagination, webhooks for freshness) |
| In-process cache | Shared cache + tiered local disk, per-tenant budgets |
| In-memory join of full fetched sets | Streaming hash join; multi-level pushdown (vendor-side JOIN where supported) |
| SQL subset parser | Full dialect via a real parser (e.g. sqlglot/duckdb) + views/materialization |
| Single process | Connectors as sidecars; horizontal scaling; a control-plane service for the registry |

**Alternatives and why this shape wins for this problem:** ETL/ELT warehouses
(copy everything, pay for it, drift), data lakes (copy + governance burden),
pure virtualization layers (great at federation, but usually lack the
source-of-truth registry and cost-aware caching). Lattice combines the three
things that matter: *registry* (truth), *federation* (zero-copy), *economics*
(cost-aware cache).

## 10. Roadmap

1. **Real connectors** — Postgres/MySQL/ClickHouse/Snowflake, S3/Parquet, and
   authenticated vendor REST with pagination.
2. **Streaming joins** and spill-to-disk for large result sets.
3. **Materialized views** as an *explicit, costed* exception to zero-copy
   (user opts in, the system shows the cost).
4. **Drift detection** — compare replica hashes against the source of truth and
   alert on divergence (surfaces the stale copy in the demo automatically).
5. **Policy engine** — residency, PII redaction, and per-query cost budgets.
