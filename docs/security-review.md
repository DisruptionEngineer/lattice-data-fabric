# Security review packet — Cycle 1

*Prepared for pilot teams' security review. This is the artifact that sits on the
critical path to every live pilot, so it's produced now rather than in Cycle 2.*

**Status: the Cycle 2 security items have shipped** — authenticated principals
(bearer token, never a tool arg), live OAuth (authorization-code + PKCE + refresh +
auto-rotation), the secret store (Azure Key Vault / any HTTP secret API), and cache
flush on permission revocation. Items still marked "remaining" are live-pilot
hardening: rate-limit queueing/fair-use, hosted multi-tenant isolation, and SOC 2.

## 1. What the gateway is

An MCP gateway that sits between a team's AI agents and its SaaS systems. It
answers queries **live and zero-copy** (data streams vendor → agent, it is not
stored), caches only when the cost model says it pays, and keeps a permission-scoped
cache so one user's cached answer is never served to another.

**It is read-only:** it exposes no tools that create, change or delete data in a
source system, and it requests read-only OAuth scopes wherever the vendor offers
them. (Proxy mode passes through only vendor tools marked read-only; write tools
are refused.)

## 1a. What we hold in Cycle 1 (log replay)

In Cycle 1 we do **not** connect to your systems or hold any credentials. We ask
for an export of agent tool-call, API-gateway or vendor API-usage logs, and replay
it offline to measure savings.

- **What we ask for:** request metadata (time, endpoint, user or role, response
  size, updated-at times). We ask you to **strip or hash record contents and
  personal data** before export; a field list is attached.
- **Where it lives:** one encrypted storage location per pilot, in [region],
  accessible to [named people]. Never used to train models or shared with other
  customers.
- **How long:** deleted within [30] days of the replay report, or on request, with
  written confirmation.
- **What you get back:** the replay report and the exact script output, so your
  team can rerun it.

## 2. Data handling (zero-copy)

- **No business data at rest by default.** Query results stream through the process
  and are returned to the caller; they are not written to durable storage.
- **The only copy is the cache.** A cached result is held in memory, keyed by
  source + normalized query + caller principal, and expires against the source's
  freshness SLA (default 300s). It is evicted by TTL and a per-source byte budget.
  Cache memory is never swapped or written to disk (swap disabled on gateway
  hosts); in a hosted deployment each customer's cache runs in its own process or
  is keyed by tenant as well as principal.
- **No cross-user sharing.** The cache key always includes the caller's principal,
  so a cached answer for user A is never served to user B.
- **Permission changes.** If a user loses access in the source system, the gateway
  can still serve their cached answer until it expires (at most the freshness SLA,
  300s by default). An admin can flush a user's or a source's cache at once.

## 3. Secrets, credentials & caller identity

- **Secret manager, not plaintext.** Credentials and OAuth tokens are resolved
  through a `SecretStore` abstraction (`src/secrets.ts`): Azure Key Vault (or any
  HTTP secret API) in production, env vars in local dev. Nothing sensitive is
  committed to the repository.
- **Real OAuth.** Vendors are connected with authorization-code + PKCE + refresh,
  verified live against Salesforce. The `OAuthTokenVault` refreshes access tokens
  automatically before expiry, so the gateway holds a durable refresh token rather
  than a long-lived credential, and rotates on a schedule.
- **Per-principal tokens.** A token vault resolves a bearer token per
  (source, principal), so each query runs under the requesting user's credentials.
- **Authenticated caller.** The caller identity comes from the transport: a bearer
  token in the `Authorization` header (HTTP) or `LATTICE_PRINCIPAL` (stdio), never
  from a tool argument. `query`, `proxy_call` and `audit_log` run under the
  authenticated principal; `audit_log` defaults to "each user sees their own
  entries".
- **Revocation.** When a user's access changes, their cached entries are flushed
  immediately (`flushCache(principal)`); the cache is also keyed per principal and
  bounded by the freshness SLA, so a revocation is reflected within that window
  even without a flush.
- **Least privilege.** Each connector sends only the bearer token for the source it
  is calling; tokens are not shared across sources, and scopes are requested
  read-only.

## 4. Audit log

- **Append-only JSONL** at `data/audit.jsonl` (path configurable via env).
- Each entry records: timestamp, `principal`, action, SQL (for queries), sources
  touched, bytes moved, vendor API calls, estimated egress cost, and cache hits/misses.
- **Tamper evidence:** each entry carries the SHA-256 hash of the previous entry,
  so a deleted or edited line is detectable (`audit.verify()`). Customers can
  stream the log to their own SIEM.
- **Who can read it:** only admins. The `audit_log` tool returns a user's own
  entries to that user, and everyone's entries only to an admin (enforced once
  authenticated principals ship in Cycle 2).
- **Retention and PII:** the log stores query text and counts, **not** result rows.
  Query text may contain values; pilot deployments should treat the log as sensitive
  and set a retention window per policy.

## 5. Threat model & open items

| Risk | Mitigation now | Remaining (Cycle 2) |
| --- | --- | --- |
| Cross-user data exposure | Permission-scoped cache key | Verify with real authenticated principals + a red-team test |
| Spoofed caller identity | Principal comes from the transport (bearer token / session), never a tool arg | Red-team test with real principals before each pilot |
| Prompt injection through the agent | Read-only tools; each query runs with the user's own permissions, so an injected agent can reach only what that user can | Per-user query and byte limits; alerting on unusual volume |
| Credential compromise | Secret store (AKV), live OAuth with PKCE + refresh + rotation, no secrets in logs | Credential-compromise runbook; rotation drill |
| Stale answers | Freshness SLA + `asOf` per source | Alerting; per-source as-of enforcement in the live path |
| Log leakage | No result rows in audit log | PII scrubbing; retention policy; access control on the log |
| Customer log exports (Cycle 1) | See §1a | Deletion confirmation process |
| Gateway compromise (hosted) | None yet | Tenant isolation, encrypted token store, self-hosted option |

## 6. Questions the pilot security team will ask (and where we stand)

- **"Do you hold our SaaS tokens?"** In a hosted deployment, yes — encrypted and
  scoped to read-only access, and you can revoke them at any time from the SaaS
  admin console. The self-hosted / customer-VPC option (Cycle 2) is the answer for
  teams that won't allow it.
- **"Can we audit every access?"** Yes — the audit log records principal + source +
  cost per query, tamper-evidently. Admins see all entries; users see their own.
- **"What happens to cached data?"** It is in-memory, keyed per principal, and
  expires against the source freshness SLA; it is not written to disk.
- **"Prove no cross-user leakage."** The cache key always includes the authenticated
  user; there are automated tests in which one user requests another's cached query
  and is refused; and a red-team test runs before each pilot goes live. The pilot
  exit gate requires **0 cross-user exposures**.
- **"Do you have SOC 2?"** Not yet. Readiness work starts in [month]; we can share
  our controls list and a completed security questionnaire now.
- **"Where is it hosted, and who are your subprocessors?"** [Cloud provider, region, list].
- **"How do we report a vulnerability or reach you in an incident?"** [Security contact and response times].

> Expect most pilots to send their own questionnaire (SIG Lite, CAIQ, or similar).
> Fill one in once now and reuse it — it saves days per pilot.
