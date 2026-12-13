# Security review packet — Cycle 1

> **How to read Claude's edits (Dec 13, 2026)**
> - Plain text is the creator's original, unchanged.
> - ~~Struck text~~ is original text that Claude proposes removing.
> - **[Claude: …]** is text Claude proposes adding.
> - Lines that start with **Claude's note:** explain why. They are not proposed packet text.
> - Anything marked "my estimate" or "unverified" has not been checked against a source.

> **Claude's overall note:** The packet is honest about what's open, which security teams respect. Three things would make a reviewer stop: (1) it doesn't cover the logs we ask pilots for in Cycle 1, which is the only data we'll actually hold this cycle; (2) today the `principal` is a value the caller supplies, so the per-user cache is only as safe as that value; (3) §2 allows cross-user cache sharing in some cases, which contradicts §1. Fix those three and the rest is polish.

*Prepared for pilot teams' security review. This is the artifact that sits on the
critical path to every live pilot, so it's produced now rather than in Cycle 2.*

## 1. What the gateway is

An MCP gateway that sits between a team's AI agents and its SaaS systems. It
answers queries **live and zero-copy** (data streams vendor → agent, it is not
stored), caches only when the cost model says it pays, and keeps a permission-scoped
cache so one user's cached answer is never served to another.
**[Claude: It is read-only: it exposes no tools that create, change or delete data in a source system, and it requests read-only OAuth scopes wherever the vendor offers them.]**

> **Claude's note:** "Read-only" is the single fact that shrinks a reviewer's threat model most. Say it first. If proxy mode (see the connector plan) passes write tools through, this line has to change.

## 1a. [Claude: What we hold in Cycle 1 (log replay)]

**[Claude: In Cycle 1 we do not connect to your systems or hold any credentials. We ask for an export of agent tool-call, API-gateway or vendor API-usage logs, and replay it offline to measure savings.]**
- **[Claude: What we ask for: request metadata (time, endpoint, user or role, response size, updated-at times). We ask you to strip or hash record contents and personal data before export; a field list is attached.]**
- **[Claude: Where it lives: one encrypted storage location per pilot, in [region], accessible to [named people]. Never used to train models or shared with other customers.]**
- **[Claude: How long: deleted within [30] days of the replay report, or on request, with written confirmation.]**
- **[Claude: What you get back: the replay report and the exact script output, so your team can rerun it.]**

> **Claude's note:** This is the question every Cycle 1 prospect will ask before sharing a log, and the packet doesn't answer it. The bracketed values are yours to fill. A data-handling agreement or NDA template for log sharing will speed this up too.

## 2. Data handling (zero-copy)

- **No business data at rest by default.** Query results stream through the process
  and are returned to the caller; they are not written to durable storage.
- **The only copy is the cache.** A cached result is held in memory, keyed by
  source + normalized query + caller principal, and expires against the source's
  freshness SLA (default 300s). It is evicted by TTL and a per-source byte budget.
  **[Claude: Cache memory is never swapped or written to disk (swap disabled on gateway hosts), and in a hosted deployment each customer's cache runs in its own process or is keyed by tenant as well as principal.]**
- **No cross-user sharing.** Because the cache key includes the caller's principal,
  a cached answer for user A is never served to user B ~~unless the two scopes are
  known to return identical rows~~. The replay measures this explicitly: the
  per-user number (honest) vs. the shared-scope number (ceiling, never counted).
- **[Claude: Permission changes. If a user loses access in the source system, the gateway can still serve their cached answer until it expires (at most the freshness SLA, 300s by default). An admin can flush a user's or a source's cache at once.]**

> **Claude's note:** The "unless the two scopes are known to return identical rows" exception contradicts §1 and invites the question "who decides they're identical?" I'd drop it for pilots. If you want shared caching later, make it an admin setting for named objects that every user can see, off by default.

> **Claude's note:** The permission-change lag is a real gap, and a reviewer will find it. Stating it with its bound (300s) and the flush control turns a finding into a documented control.

## 3. Secrets & credentials

- **Secret references, not secrets.** The catalog stores `{ "kind": "env", "key":
  "CRM_API_KEY" }`; the value is injected at query time and is never persisted in
  the catalog or logs.
- **Per-principal tokens.** A token vault resolves a bearer token for each
  (source, principal), so a query runs under the requesting user's credentials.
  The vault is a local file (`config/tokens.json`, gitignored) today and is the
  seam where a real OAuth client (authorization-code + refresh + rotation) plugs
  in during Cycle 2.
  **[Claude: The local file is for development only and is not used with customer credentials. Live pilots start only once tokens are encrypted at rest and stored in a managed secret store.]**
- **Least privilege.** Each connector sends only the bearer token for the source
  it is calling; tokens are not shared across sources.
- **[Claude: Who the caller is. Today the `principal` is a value the calling agent supplies, so it is only trusted in local demos. Before any live pilot, the principal comes from an authenticated session (the user's OAuth identity), never from a tool argument.]**

> **Claude's note:** This is the most important edit. The whole "per-user cache" and "runs under the user's credentials" story rests on the principal being real. If an agent can pass any principal string, a prompt-injected agent could ask for another user's cached answer or token. The roadmap already plans authenticated principals in Cycle 2; the packet should say plainly that live routing waits for it.

## 4. Audit log

- **Append-only JSONL** at `data/audit.jsonl` (path configurable via
  `LATTICE_AUDIT_LOG`).
- Each entry records: timestamp, `principal`, action, SQL (for queries), sources
  touched, bytes moved, vendor API calls, estimated egress cost, and cache hits/misses.
- **Retention and PII:** the log stores query text and counts, **not** result rows.
  Query text may contain values; pilot deployments should treat the log as sensitive
  and set a retention window per policy (rotation/retention is a deployment setting).
- **[Claude: Tamper evidence: each entry carries a hash of the previous entry, so a deleted or edited line is detectable. Customers can stream the log to their own SIEM.]**
- **[Claude: Who can read it: only admins. The `audit_log` MCP tool returns a user's own entries to that user, and everyone's entries only to an admin.]**

> **Claude's note:** "Append-only" on a plain file is a convention, not a control, so a reviewer will ask how it's enforced. Hash chaining is cheap. The `audit_log` tool in §6 would otherwise let any agent read every user's query text, which can contain customer names and values.

> **Claude's note:** The environment variable uses the name Lattice. Since the name isn't settled and Lattice is an existing HR software brand, I'd keep it out of anything a prospect reads.

## 5. Threat model & open items (Cycle 2)

| Risk | Mitigation now | Remaining (Cycle 2) |
| --- | --- | --- |
| Cross-user data exposure | Permission-scoped cache key | Verify with real authenticated principals + a red-team test |
| Credential compromise | Secret refs, per-principal tokens, no secrets in logs | Live OAuth with rotation; token encryption at rest; credential-compromise runbook |
| Stale answers | Freshness SLA + `asOf` per source | Alerting; per-source as-of enforcement in the live path |
| Log leakage | No result rows in audit log | PII scrubbing; retention policy; access control on the log |
| **[Claude: Spoofed caller identity]** | **[Claude: Principal is caller-supplied (demo only)]** | **[Claude: Principal taken only from the authenticated session; no live pilot before this ships]** |
| **[Claude: Prompt injection through the agent]** | **[Claude: Read-only tools; each query runs with the user's own permissions, so an injected agent can reach only what that user can]** | **[Claude: Per-user query and byte limits; alerting on unusual volume]** |
| **[Claude: Customer log exports (Cycle 1)]** | **[Claude: See §1a]** | **[Claude: Deletion confirmation process]** |
| **[Claude: Gateway compromise (hosted)]** | **[Claude: None yet]** | **[Claude: Tenant isolation, encrypted token store, self-hosted option]** |

## 6. Questions the pilot security team will ask (and where we stand)

- **"Do you hold our SaaS tokens?"** In a hosted deployment, yes ~~— that is the
  product~~ **[Claude: , encrypted and scoped to read-only access, and you can revoke them at any time from the SaaS admin console]**. The self-hosted / customer-VPC option (Cycle 2) is the answer for teams
  that won't allow it.
- **"Can we audit every access?"** Yes — the audit log records principal + source +
  cost per query; it is exposed via the `audit_log` MCP tool. **[Claude: (admins see all entries; users see their own)]**
- **"What happens to cached data?"** It is in-memory, keyed per principal, and
  expires against the source freshness SLA; it is not written to disk.
- **"Prove no cross-user leakage."** ~~The replay harness reports the per-user vs.
  shared hit rates; a per-user hit rate at or below the shared ceiling is the
  evidence, and~~ **[Claude: The cache key always includes the authenticated user, there are automated tests in which one user requests another's cached query and is refused, and a red-team test is run before each pilot goes live. In addition,]** the pilot exit gate requires **0 cross-user exposures**.
- **[Claude: "Do you have SOC 2?" Not yet. Readiness work starts in [month], and we can share our controls list and a completed security questionnaire now.]**
- **[Claude: "Where is it hosted, and who are your subprocessors?" [Cloud provider, region, list].]**
- **[Claude: "How do we report a vulnerability or reach you in an incident?" [Security contact and response times].]**

> **Claude's note:** The original answer to "prove no cross-user leakage" uses hit rates, which measure savings, not isolation. A reviewer will read it as a non-answer. Tests that try to cross users and fail are the evidence they want.

> **Claude's note:** Expect most pilots to send their own questionnaire (for example SIG Lite or CAIQ). Filling one in once now and reusing it will save days per pilot (my estimate).
