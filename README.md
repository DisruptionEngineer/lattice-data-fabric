# Lattice — Zero-Copy Data Fabric

> **Working name.** "Lattice" is a placeholder pending a trademark/domain check (it
> collides with an existing HR software brand). Rename before serious public promotion.

> The value of data isn't in *storing* it — it's in *knowing about* it.
> Lattice is a metadata-driven control plane that queries vendor data in place,
> so you stop paying for multiple copies.

Lattice solves the multi-platform data-storage headache with three ideas:

1. **Source-of-truth registry** — one declarative catalog that says *where* every
   entity lives, who owns it, and which copies are stale duplicates you must ignore.
2. **Zero-copy federation** — one unified SQL query across every vendor, with
   predicates, projections, and join keys *pushed down* so data streams
   vendor → requester without ever landing in your storage.
3. **Cost-aware cache** — the only place a copy is ever made, and only when the
   economics say caching is cheaper than re-fetching. Local/on-prem sources are
   never cached (live is free and freshest).

It's exposed as an **MCP server**, so any MCP-capable agent or client (DeepSeek
Harness, Claude Desktop, your own app) can drive it with ten tools.

---

## Quickstart

Requires **Node.js ≥ 20** (only `typescript` + `@types/node` are dev dependencies;
the server itself has **zero runtime dependencies**).

```bash
cd data-fabric
npm install          # installs typescript + @types/node (dev only)
npm run build        # compiles src/ -> dist/
npm run demo         # boots the fabric and runs the showcase queries
npm run capture      # record live fetches -> CaptureEvent JSONL (--scope/--source)
npm run replay       # quota-weighted call-reduction + freshness replay
npm run gateway      # "same agent, add gateway" call-reduction demo
npm test             # 68-check self-test (engine + replay + ingest + proxy + oauth + quota + auth + MCP protocol)
npm start            # starts the MCP server over stdio
npm run start:http   # starts the MCP server as a remote HTTP service (Docker-ready)
```

Docker: `docker build -t lattice . && docker run -p 8080:8080 lattice` (health at
`/health`, MCP at `POST /mcp`). Every push runs `npm ci && npm run build && npm test`
in GitHub Actions (`.github/workflows/ci.yml`).

**Live instance:** https://lattice-data-fabric.fly.dev/mcp (deployed via `fly.toml`).

`npm run demo` is the fastest way to see the whole idea in action: a three-way
federated join across a SaaS CRM, an on-prem billing DB, and a CSV file drop —
with the stale duplicate copy deliberately ignored.

---

## The demo scenario

Three vendors, one anti-pattern:

| Source | Type | Source of truth for |
| --- | --- | --- |
| `crm` (Acme CRM) | REST vendor SaaS | `customer` |
| `billing` (Legacy Billing DB) | on-prem relational | `order` |
| `warehouse` (Product Catalog) | vendor CSV file drop | `product` |
| `salesforce` (Salesforce) | vendor SaaS (SOQL/REST) | `account` |

The billing DB also contains a `customer_snapshot` — a denormalized **copy** of
the CRM customers, with a stale email for Alice (`alice.old@acme.com`). This is
exactly the duplicate that costs you money and drifts out of sync.

Lattice resolves `customer` to the CRM and *never* reads the snapshot:

```sql
-- a single query spans three vendors, with nothing copied to your storage:
SELECT customer.name, customer.region,
       product.name, product.category,
       order.amount, order.status
FROM order
JOIN customer ON order.customer_id = customer.id
JOIN product  ON order.product_id  = product.id
WHERE order.status = 'paid'
```

The result carries **provenance** for every column — where it actually came from —
and a **cost** line showing bytes moved, vendor API calls, and estimated egress.

---

## Phase 1 wedge capabilities

The pieces that make the "cost + trust guard" measurable are now in place:

- **Permission-scoped cache** — cache keys include the caller's `principal`, so one
  user's cached answer is never served to another (`query(sql, { principal })`).
- **Capture CLI** (`npm run capture`) — record live fetches into the `CaptureEvent`
  JSONL with `--scope`/`--source` filters, for offline replay of real traffic.
- **Log-ingestion adapters** — map agent tool-call / API-gateway / vendor-usage logs
  into `CaptureEvent`, with **principal fallback** (no user field → each call is its
  own principal) and **freshness ground-truth** detection (no response body → marked
  unscored, so it can't pass the freshness gate on its own).
- **Offline replay harness** (`npm run replay`) — replays a capture log through the
  *same* cache logic and reports quota-weighted call reduction + freshness, in
  per-user scope (the honest number) and shared scope (the ceiling).
- **Per-API billing model** (`config/billing.json`) — counts what each API actually
  charges or blocks: Salesforce daily-allocation, Stripe rate-limit, HubSpot/Zendesk/
  Jira tier caps. The cache also caches `quotaScarce` sources (Stripe) to avoid
  throttled calls, not just egress dollars.
- **`asOf` per source** — every query result carries a source-level as-of time.
- **Thin SaaS connectors** — Salesforce (SOQL), HubSpot (CRM v3 list), Stripe (list)
  — each with pushdown, pagination, and asOf, tested against mock vendors.
- **OAuth passthrough + audit log** — per-principal bearer tokens from
  `config/tokens.json`, and an append-only audit trail at `data/audit.jsonl`.
- **Security review packet** — [docs/security-review.md](docs/security-review.md).
- **Proxy mode** — an MCP *client* that wraps vendors' own MCP servers (Salesforce,
  HubSpot, Stripe, Jira, …): pass through read-only tools, apply the permission-scoped
  cache, quota counting and audit to their tool calls, and refuse write tools. Adding
  a vendor becomes a config entry (`config/mcp-servers.json`), not a connector.
- **Tamper-evident audit log** — each entry carries the SHA-256 hash of the previous
  one, so a deleted or edited line is detectable (`audit_log` returns a `verified`
  result).
- **Remote deployment** — a streamable-HTTP MCP transport (`src/http.ts`) plus a
  `Dockerfile`, so the same server runs hosted, not just over local stdio.
- **Real OAuth client** — authorization-code + refresh + rotation (`src/oauth.ts`),
  wired behind the token-vault interface for live per-user identity.
- **Quota enforcement** — a token-bucket rate limiter + 24h rolling daily budget +
  priority reserve, wired into every live call, so the gateway *refuses* calls (with
  a reason + retry hint) instead of just reporting them (`src/quota.ts`).
- **Authenticated principals** — the caller is derived from the transport (a bearer
  token in the `Authorization` header via `src/auth.ts`), never from a tool argument;
  `query`/`proxy_call`/`audit_log` run under the authenticated identity.
- **Declarative connector engine** — a JSON spec per API (`config/connectors/*.json`)
  drives one generic connector (`src/connectors/declarative.ts`), so a new source is a
  spec file, not hand-written code.

On the synthetic 5-day replay, the per-user number is **60% quota-weighted call
reduction with 0 answers past SLA and 0 stale-and-wrong answers** — clearing the
phase-1 go bar (≥50%, 0 breaches). See
[docs/roadmap.md](docs/roadmap.md) and [docs/one-pager.md](docs/one-pager.md).

---

## Connecting to an MCP client

The server speaks MCP over stdio (`dist/index.js`). Point any MCP client at it.

**DeepSeek Harness / Claude Desktop style config:**

```json
{
  "mcpServers": {
    "lattice": {
      "command": "node",
      "args": ["C:\\Users\\you\\data-fabric\\dist\\index.js"],
      "env": { "CRM_API_KEY": "your-secret" }
    }
  }
}
```

Set `CRM_API_KEY` to exercise the secret-reference path (the connector injects
`Authorization: Bearer <key>`; the demo vendor accepts `demo-key` or no key).
`LATTICE_CONFIG` and `LATTICE_DATA_DIR` override the catalog and data locations.

---

## MCP tools

| Tool | What it does |
| --- | --- |
| `catalog` | List sources + entities with ownership and replica registrations. |
| `source_of_truth(entity)` | Resolve an entity to its single source of truth + known duplicates. |
| `query(sql)` | Run a unified federated query, with provenance and cost per result. |
| `freshness(entity?)` | Staleness of each entity against its freshness SLA. |
| `lineage(entity?, field?)` | Provenance + recent query traces for an entity/field. |
| `cost_report` | Bytes moved, API calls, estimated egress, cache hit rate. |
| `health` | Reachability + latency of each source. |
| `audit_log` | Recent audit entries (optionally per principal) + tamper-evidence verification. |
| `proxy_tools` | List wrapped vendor MCP servers and their read-only tools. |
| `proxy_call` | Call a read-only tool on a wrapped vendor MCP server (write tools refused). |

---

## Unified query language (SQL subset)

```text
SELECT field | entity.field | *  [, ...]
FROM   entity [alias]
[ JOIN | INNER JOIN | LEFT JOIN  entity [alias]  ON a.field = b.field ] ...
[ WHERE predicate ]
[ LIMIT n ]

predicate := expr (AND expr)* | expr (OR expr)*
expr      := field op value | field IN (v, ...) | field LIKE 'pattern'
op        := = | != | <> | < | > | <= | >=
value     := 'string' | number | TRUE | FALSE | NULL     (LIKE: % = any, _ = one)
```

Unqualified fields resolve against the query's entities; an ambiguous name
(e.g. `name` when both `customer` and `product` are joined) must be qualified.

---

## Project layout

```
data-fabric/
├── config/catalog.json     # THE source-of-truth registry (declarative)
├── data/products.csv       # vendor "file drop" demo data
├── docs/architecture.md    # the design doc
├── src/
│   ├── index.ts            # entry: boot fabric + MCP stdio server
│   ├── fabric.ts           # orchestrator
│   ├── catalog.ts          # source-of-truth registry
│   ├── config.ts           # catalog loader (secret refs, path resolution)
│   ├── cost.ts             # egress/storage cost model
│   ├── cache.ts            # cost-aware cache
│   ├── observability.ts    # metrics + lineage + freshness
│   ├── connectors/         # rest / relational / file / salesforce / hubspot / stripe
│   ├── engine/             # sql.ts, plan.ts (planner), exec.ts (executor)
│   ├── proxy/              # MCP client + gateway (wrap vendor MCP servers)
│   ├── replay/             # capture, ingest, billing model, cache simulator, generator
│   ├── audit.ts            # append-only audit log
│   ├── tokens.ts           # per-principal token vault (OAuth passthrough)
│   ├── demo/               # seed data, mock vendors (HTTP + MCP), demos
│   ├── mcp/                # protocol.ts (stdio JSON-RPC), server.ts, tools.ts
│   └── test/selftest.ts    # 68-check self-test
└── package.json
```

The full design rationale, cost model math, governance, and production path are
in [docs/architecture.md](docs/architecture.md).
