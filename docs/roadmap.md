# Development roadmap → go-to-market

*Sequenced dev cycles from today's state to a marketable product. Grounded in the
["Zero-copy data fabric market and value report"](<C:/Users/disru/Downloads/Zero-copy data fabric market and value report.md>) and the
["Go-to-market phase 1: prove the wedge (revised)"](<C:/Users/disru/Downloads/Go-to-market phase 1 prove the wedge (revised).md>).
Edits of Dec 13, 2026 incorporated throughout.*

---

## 0. Where we are today

Phase 1's **build list is done and tested** (32/32 checks pass):

| Capability | Status |
| --- | --- |
| Zero-copy federated query + source-of-truth registry + cost-aware cache + MCP tools | ✅ (v1) |
| Permission-scoped cache (`principal` in the cache key) | ✅ |
| Offline replay harness (quota-weighted reduction + freshness) | ✅ |
| `asOf` per source in results | ✅ |
| Thin Salesforce connector + mock vendor | ✅ |
| Per-principal token vault + append-only audit log | ✅ |
| "Same agent, add gateway" demo + one-pager | ✅ |

**Synthetic proof:** 60% quota-weighted call reduction, 0 freshness breaches, 0 stale-and-wrong
answers (replay); 11 → 3 vendor API calls (73%) with zero query changes (gateway demo).
These numbers come from **our own synthetic traffic** — use them to show how the
measurement works, not as evidence of savings in any prospect-facing material.

> "0 breaches" = 0 freshness breaches (stale-and-wrong answers). Cross-user data
> exposure is a separate metric, tracked and gated in its own right (§4, §8).

**Not yet:** real traffic, a real OAuth handshake, connector breadth, live pilots,
a hosted/multi-tenant service.

**Shipped since this was drafted (Dec 13):** real OAuth (authorization-code + PKCE
+ refresh, verified live against Salesforce), authenticated principals (bearer
token, never a tool arg), the secret store (Azure Key Vault), cache flush on
revocation, live observability (`/status` + `/dashboard` + alerts), drift detection,
quota enforcement + fair-use accounting + rate-limit queueing, measured-savings
reporting, the full log-ingestion path (`capture` + `ingest` + `replay`), and a
self-hosted `docker-compose`. The hosted endpoint
(`lattice-data-fabric.fly.dev/mcp`) queries a live Salesforce org end-to-end.

**Still not yet:** real *traffic* (a prospect's logs), connector breadth beyond the
thin set, live pilots, a multi-tenant control plane, the engine overlay, SOC 2.

---

## 1. North star & strategic frame

Three decisions from the market report, locked in for the rest of the roadmap:

1. **We are not a general data fabric.** We are the **cost + trust guard for AI
   agents reading SaaS data** — an MCP gateway that answers live, caches only when
   it pays, keeps agents inside quotas, and proves per-query cost and freshness.
2. **The moat is the control point + telemetry, not the cache algorithm.** Whoever
   sits between agents and SaaS owns the cost signal; the cost signal is what we
   price on — **a share of measured savings where the API bills per call or per
   overage, and reliability/audit/residency where the pain is throttling** (§7.3).
3. **Connectors are an overlay, not a breadth race.** Don't try to match CData's
   350 sources. Ship the cache/registry/telemetry on top of an existing engine
   (Trino, DataFusion, Steampipe, CData). CData is both the likeliest partner and
   the closest competitor.

**Exit criteria that never change:** the wedge is only worth pursuing if it **cuts
quota-weighted SaaS calls by ≥50%, counted the way each API actually charges or
blocks**, serves **0** answers older than SLA, and converts teams to paid pilots.
Otherwise it's a feature incumbents will add.

---

## 2. The next several dev cycles at a glance

| Cycle | Objective | Duration | Exit gate |
| --- | --- | --- | --- |
| **1 — Real traffic** | Replace synthetic proof with a real billable-call-reduction number | 2–3 wks | ≥2 teams' real logs replayed, ≥50% / 0 breaches |
| **2 — Live pilots** | Route a real pilot's traffic through the gateway with per-user OAuth | 6–10 wks | 3 paid pilots live; WTP + budget owner identified; 0 cross-user exposures |
| **3 — Productize the overlay** | Turn the gateway into a repeatable hosted product | 1–2 mo | N paying teams (set N now, e.g. 5–10); <1 day onboarding; a partner signal |
| **4 — Scale & exit posture** | Enterprise readiness + strategic optionality | ongoing | Net revenue retention >100% once 12 months of data exist (until then, pilots expanding to more sources/agents); an inbound strategic conversation |

Kill/pivot check at the end of **Cycle 1**, again after **Cycle 2**, and again at
the end of **Cycle 3** if paying teams stay under N.

**Timing:** Cycle 1's build can start now; the outreach funnel should start the
week of **January 4** (starting the week of Dec 14 loses two of three weeks to the
Christmas/New Year holidays).

---

## 3. Cycle 1 — Real traffic (finish Phase 1's proof)

**Objective:** stop arguing from synthetic data; produce a measured number from a
prospect's actual agent traffic.

**Build**
- [ ] `capture` CLI — record live fetches through the fabric into the `CaptureEvent`
      JSONL (the hook already exists in `src/engine/exec.ts`; add the runner + a
      `--scope` and `--source` filter).
- [ ] Log-ingestion adapters — map agent tool-call logs, API-gateway logs, and
      vendor API-usage logs into `CaptureEvent` (one small mapper per log shape).
- [ ] **Principal fallback** — when a log has no user/role field, treat every call
      as its own principal (no cache sharing), so the replay number stays honest
      instead of inflated.
- [ ] **Freshness ground truth from logs** — ask for response bodies or record
      updated-at times in every log request. A log without them can show call
      reduction but cannot score freshness, so it can't pass the gate on its own.
- [ ] `billing.json` per-API model — Salesforce (daily allocation + concurrency),
      Stripe (rate-limit retries), HubSpot/Zendesk/Jira (tier caps). Count what each
      API actually charges/blocks, not raw calls. **Confirm each model against the
      pilot team's own contract; the defaults are guesses until then.**
- [ ] 1–2 more thin connectors (HubSpot, Stripe) + mock vendors, so the replay and
      the pilots have a second/third SaaS surface.
- [ ] **Proxy mode (the connector unlock)** — an MCP *client* that wraps vendors'
      own hosted MCP servers (Salesforce, HubSpot, Stripe, Jira, Notion, …): pass
      through read-only tools, apply the permission-scoped cache, quota counting and
      audit to their tool calls, and refuse write tools. Test against two vendor
      servers. Adding a vendor becomes a config entry, not a connector. Ask prospects
      for MCP tool-call logs, and confirm per vendor whether MCP calls count against
      API quotas.
- [ ] **Security review packet (moved up from Cycle 2)** — audit-log retention,
      secret handling, token scopes, and a data-handling write-up. It is on the
      critical path to every pilot, so start it now.

**Go-to-market (parallel — this is the slow path, start now)**
- Run the funnel from the revised plan: reach **30** teams → **15–20** conversations
  → **3–5** log exports → **3** pilot commitments. **Ask for logs, not live
  routing** (a security review takes longer than this cycle).
- Anchor questions on what *happened*: throttling errors, add-on purchases, stale
  answers, blocked rollouts — and "what would you pay to never think about this,
  and from whose budget?"

The funnel rarely completes in 2–3 weeks. Expect Cycle 1's build to finish before
its go-to-market work does, and let the exit gate wait for the logs rather than
shortening the funnel.

**Exit gate (go / extend / kill)**
- **Go:** real replays from **≥2 teams, each covering ≥5 working days of logs (1 day
  minimum)**, show ≥50% quota-weighted reduction with 0 past-SLA and 0 breaches, and
  ≥3 teams signal a pilot.
- **Extend once (2 wks):** 30–50% reduction, or 1–2 committed teams — retest the
  single highest-repeat endpoint.
- **Kill:** <30%, any unfixable freshness breach, or no team will share logs.
  → fall back to the cross-cloud egress wedge (see "Fallback wedge" in the revised
  phase 1 plan).

---

## 4. Cycle 2 — Live-routing pilots

**Objective:** put the gateway in front of real traffic with the security model
the market demands (64% of leaders name security the #1 MCP blocker).

**Build**
- [ ] Real OAuth client — authorization-code + refresh + rotation, replacing the
      file-vault stub in `src/tokens.ts` (the per-principal resolution already
      exists; swap the backing store for a live OAuth client). For Salesforce this
      means an OAuth app the customer's admin installs and approves — budget for
      that step in every pilot.
- [ ] Authenticated principals — map an MCP request to a real user/role (not just
      a string argument): HTTP auth header / MCP roots / session.
- [ ] Rate-limit queueing + fair use — the "25 concurrent, daily budget" problem:
      queue, shed, and budget across many agents sharing one org, with a **priority
      rule for when the daily budget is nearly spent** (which agents/users get the
      last calls).
- [ ] Live observability — cost per agent / user / query; freshness dashboard;
      alerting on quota burn rate.
- [ ] Security review artifacts — started in Cycle 1; finish and tailor per pilot.
- [ ] Self-hosted / customer-VPC deployment — for pilots whose security team won't
      let a vendor hold their SaaS tokens. Often the difference between a pilot and
      a stalled review.

**Go-to-market**
- Sign **3 paid pilots**. Route each team's traffic through the gateway and hand
  them their own replay number *and* their live number. **Set the pilot price before
  the first sales call, even a small one, so "paid" is a real test.**
- Validate pricing: per-source + per-agent (Team) vs. share of measured savings
  (Enterprise). Identify the budget owner in each account.

**Exit gate:** 3 pilots live; ≥1 team states the dollar value of the overages/upgrades
they avoid (value-in-their-words); pricing direction chosen; **0 cross-user data
exposures, verified with real principals**. Kill or pivot if pilots stall on
security review twice.

---

## 5. Cycle 3 — Productize the overlay

**Objective:** stop being a one-off gateway; become a repeatable hosted product,
and execute the overlay strategy against the connector long tail.

**Build**
- [ ] **Overlay on an engine** — run the cache/registry/telemetry on Trino or
      DataFusion for databases and lakes. The SaaS connector question is answered by
      the three-layer strategy (§7.1): proxy mode by default, declarative specs where
      joins/pushdown are needed, Steampipe (after a licence check) for the long tail.
- [ ] Multi-tenant control plane — hosted registry + cache + telemetry; per-tenant
      byte/quota budgets; admin console. **Keep the self-hosted option from Cycle 2
      alongside it.**
- [ ] Pricing instrumentation — measured-savings report (per-call/overage dollars
      avoided) that backs the Enterprise "share of savings" tier.
- [ ] Residency + PII controls; drift detection scoped to **our own cache vs. the
      source** (not "find stale copies elsewhere in the customer's stack" — that's a
      different product).
- [ ] Free developer tier (CData already offers one). Consider releasing an
      open-source, local-only MCP server in Cycle 2 instead, to start the developer
      funnel earlier (fork 2 in §7).
- [ ] **SOC 2 readiness starts here at the latest** — a Type II report needs a
      months-long observation period, and pilot security teams will ask for it.

**Go-to-market**
- Distribute through MCP directories and agent tool marketplaces.
- Partner conversation with CData (and a secondary with Trino/Starburst) — share
  as little of the cost model as the partnership needs until pilots are secured.

**Exit gate:** N paying teams; a new team onboards in <1 day; a credible partner
signal or inbound. If the overlay can't be plugged into an existing engine, revisit
whether to stay read-only standalone.

---

## 6. Cycle 4 — Scale & exit posture

**Objective:** enterprise readiness and strategic optionality, without expanding scope.

**Build**
- [ ] SSO/SAML/SCIM, RBAC, residency enforcement, SLAs, HA, and credential-compromise
      response (the gateway holds SaaS tokens — it's a high-value target).
- [ ] Compliance baseline (SOC 2) and a red-team pass on the cache/auth path.
- [ ] **Keep it read-only.** Writes across systems (transactions, retries, approvals)
      stay out — per the report, that's the multi-year trap.

**Go-to-market / exit**
- Enterprise deals; test strategic interest. The report's exit path: Salesforce
  paid ~$8B for Informatica, SAP bought Dremio — the "AI data control plane" is a
  market incumbents are actively buying. Most likely near-term outcomes: plug into
  CData (350 connectors, no cost model), then Starburst/Denodo, or a cloud vendor
  wanting agent-cost governance.

**Exit gate:** net revenue retention >100% (once 12 months of data exist); one
inbound strategic conversation. Position the cache/registry/telemetry as separable
so it can plug into a buyer.

---

## 7. Decision forks to resolve as we go

1. **Connector strategy (three layers)** — resolved as: **proxy mode by default**
   (wrap vendors' own MCP servers — hundreds of sources as config), then
   **declarative connectors** (a YAML/OpenAPI-generated spec per API, run by one
   engine) where SQL, joins and pushdown are needed, then **Steampipe or CData for
   the long tail** (after a licence check). Hand-build only the top ~10 APIs' cost
   models. Measure **share of a pilot's calls covered (≥80%)**, not connector count.
2. **Open-core vs. closed** — open-source the MCP server + registry format + a few
   connectors to win developers (Dremio/CData both did); charge for the hosted
   service, optimizer, SSO, audit, residency.
3. **Savings-share vs. reliability pricing** — **decide per API, not per customer**:
   where the API bills per call/overage, price on savings; where the pain is
   throttling (no dollar bill), price on reliability/audit/residency.

## 8. Definition of done: "go to market"

We are GTM-ready when, with **no query changes by the customer**:

- the gateway cuts a real team's **quota-weighted SaaS calls ≥50%** with **0 stale
  answers** (proven on their own traffic, not ours);
- **3 paying pilots** are live on per-user OAuth with an audit trail;
- **0 cross-user data exposures** across those pilots;
- a new team can onboard in **<1 day** via the free developer tier (enterprise
  onboarding, with admin-approved OAuth and a security review, gets its own target);
- the savings number is reproducible enough to price a **share of measured savings**
  where the API bills per call or per overage.

## 9. What must be tracked per cycle

- **Team & runway** — name who builds each cycle's work and how many months of
  runway each cycle consumes (Cycles 2–3 add OAuth, self-hosting, a multi-tenant
  service and SOC 2 work).
- **Competitor watch** — Starburst has said dollar-based limits are coming, and
  CData now has a free developer tier. Re-check both at every cycle gate; either
  could close the gap the wedge depends on.
- **Name check** — run a trademark and domain check before anything goes public
  (per the revised phase 1 plan; "Lattice" is an existing HR brand).
- **Developer-funnel metric** — the free tier needs its own number (e.g. sign-ups →
  first live query), or Cycle 3's "<1 day onboarding" can't be measured.
