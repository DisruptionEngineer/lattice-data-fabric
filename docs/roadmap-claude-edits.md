# Development roadmap → go-to-market

*Sequenced dev cycles from today's state to a marketable product. Grounded in the
["Zero-copy data fabric market and value report"](<C:/Users/disru/Downloads/Zero-copy data fabric market and value report.md>) and the
["Go-to-market phase 1: prove the wedge (revised)"](<C:/Users/disru/Downloads/Go-to-market phase 1 prove the wedge (revised).md>).*

> **How to read Claude's edits (Dec 13, 2026)**
> - Plain text is the creator's original, unchanged.
> - ~~Struck text~~ is original text that Claude proposes removing.
> - **[Claude: …]** is text Claude proposes adding.
> - Lines that start with **Claude's note:** explain why. They are not proposed roadmap text.
> - Anything Claude marks "my estimate" or "from memory" has not been checked against a source.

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

**Synthetic proof:** 60% quota-weighted call reduction, 0 past-SLA, 0 breaches (replay);
11 → 3 vendor API calls (73%) with zero query changes (gateway demo).
**[Claude: These numbers come from our own synthetic traffic. Use them to show how the measurement works, not as evidence of savings, in any material a prospect sees.]**

> **Claude's note:** "0 breaches" should say what kind of breach: cross-user data exposure, freshness, or quota. The go bar counts them separately.

**Not yet:** real traffic, a real OAuth handshake, connector breadth, live pilots,
a hosted/multi-tenant service.

---

## 1. North star & strategic frame

Three decisions from the market report, locked in for the rest of the roadmap:

1. **We are not a general data fabric.** We are the **cost + trust guard for AI
   agents reading SaaS data** — an MCP gateway that answers live, caches only when
   it pays, keeps agents inside quotas, and proves per-query cost and freshness.
2. **The moat is the control point + telemetry, not the cache algorithm.** Whoever
   sits between agents and SaaS owns the cost signal; the cost signal is what we
   price on ~~(share of measured savings)~~ **[Claude: (share of measured savings where the API bills per call or per overage; reliability, audit and residency where the pain is throttling, as §7.3 says)]**.
3. **Connectors are an overlay, not a breadth race.** Don't try to match CData's
   350 sources. Ship the cache/registry/telemetry on top of an existing engine
   (Trino, DataFusion, Steampipe, CData). CData is both the likeliest partner and
   the closest competitor.

**Exit criteria that never change:** the wedge is only worth pursuing if it ~~cuts
*billable* SaaS cost (≥50%, quota-weighted)~~ **[Claude: cuts quota-weighted SaaS calls by ≥50%, counted the way each API actually charges or blocks]**, serves **0** answers older than SLA,
and converts teams to paid pilots. Otherwise it's a feature incumbents will add.

> **Claude's note:** Point 2 and the exit criteria said "share of measured savings" and "billable cost", which contradicts §7.3 and the revised phase 1 plan. As far as I know (not checked), Salesforce and Stripe don't charge per call, so a "billable cost" metric can read as zero on exactly the APIs we lead with.

---

## 2. The next several dev cycles at a glance

| Cycle | Objective | Duration | Exit gate |
| --- | --- | --- | --- |
| **1 — Real traffic** | Replace synthetic proof with a real billable-call-reduction number | 2–3 wks | ~~≥1 real log replayed ≥50% / 0 breaches~~ **[Claude: ≥2 teams' real logs replayed, ≥50% / 0 breaches]** |
| **2 — Live pilots** | Route a real pilot's traffic through the gateway with per-user OAuth | ~~3–4 wks~~ **[Claude: 6–10 wks]** | 3 paid pilots live; WTP + budget owner identified |
| **3 — Productize the overlay** | Turn the gateway into a repeatable hosted product | 1–2 mo | ~~N paying teams~~ **[Claude: N paying teams, with N set now (for example 5 to 10)]**; <1 day onboarding; a partner signal |
| **4 — Scale & exit posture** | Enterprise readiness + strategic optionality | ongoing | ~~Net retention > 1~~ **[Claude: net revenue retention above 100% once 12 months of data exist; until then, pilots expanding to more sources or agents]**; an inbound strategic conversation |

Kill/pivot check happens at the end of **Cycle 1** and again after **Cycle 2** **[Claude: and again at the end of Cycle 3 if paying teams stay under N]**.

> **Claude's note:** Cycle 2 at 3–4 weeks is the riskiest number in the roadmap. Each pilot needs a security review plus an admin-approved OAuth app before any live traffic, and those rarely clear in a month (my estimate). One team's replay in Cycle 1 is an anecdote; two is the minimum for a pattern.

> **Claude's note on timing:** If Cycle 1 starts Monday, December 14, it runs into the Christmas and New Year weeks, when the outreach funnel will be slow. Starting the build now and the outreach on January 4 avoids losing two of its three weeks.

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
- [ ] **[Claude: Principal fallback — when a log has no user or role field, treat every call as its own principal (no cache sharing). This keeps the replay number honest instead of inflated.]**
- [ ] **[Claude: Freshness ground truth from logs — ask for response bodies or record updated-at times in every log request. A log without them can show call reduction but cannot score freshness, so it can't pass the gate on its own.]**
- [ ] `billing.json` per-API model — Salesforce (daily allocation + concurrency),
      Stripe (rate-limit retries), HubSpot/Zendesk/Jira (tier caps). The metric
      must count what each API actually charges, not raw calls. **[Claude: Confirm each model against the pilot team's own contract; the defaults are guesses until then.]**
- [ ] 1–2 more thin connectors (HubSpot, Stripe) + mock vendors, so the replay and
      the pilots have a second/third SaaS surface.
- [ ] **[Claude: Security review packet (moved up from Cycle 2) — audit-log retention, secret handling, token scopes and a data-handling write-up. It is on the critical path to every pilot, so start it now.]**

**Go-to-market (parallel — this is the slow path, start now)**
- Run the funnel from the revised plan: reach **30** teams → **15–20** conversations
  → **3–5** log exports → **3** pilot commitments. **Ask for logs, not live
  routing** (a security review takes longer than this cycle).
- Anchor questions on what *happened*: throttling errors, add-on purchases, stale
  answers, blocked rollouts — and "what would you pay to never think about this,
  and from whose budget?"

> **Claude's note:** The funnel above rarely completes in 2–3 weeks (my estimate). Expect Cycle 1's build to finish before its go-to-market work does, and let the exit gate wait for the logs rather than shortening the funnel.

**Exit gate (go / extend / kill)**
- **Go:** ~~≥1 real replay~~ **[Claude: real replays from ≥2 teams, each covering at least 5 working days of logs (1 day minimum),]** shows ≥50% quota-weighted reduction with 0 past-SLA and
  0 breaches, and ≥3 teams signal a pilot.
- **Extend once (2 wks):** 30–50% reduction, or 1–2 committed teams — retest the
  single highest-repeat endpoint.
- **Kill:** <30%, any unfixable freshness breach, or no team will share logs.
  → fall back to the cross-cloud egress wedge (more crowded; ~~see §6~~ **[Claude: see the "Fallback wedge" section of the revised phase 1 plan]**).

> **Claude's note:** §6 in this roadmap is Cycle 4, so the old reference pointed nowhere.

---

## 4. Cycle 2 — Live-routing pilots

**Objective:** put the gateway in front of real traffic with the security model
the market demands (64% of leaders name security the #1 MCP blocker).

**Build**
- [ ] Real OAuth client — authorization-code + refresh + rotation, replacing the
      file-vault stub in `src/tokens.ts` (the per-principal resolution already
      exists; swap the backing store for a live OAuth client). **[Claude: For Salesforce this means an OAuth app that the customer's admin installs and approves (from memory, not checked). Budget for that approval step in every pilot.]**
- [ ] Authenticated principals — map an MCP request to a real user/role (not just
      a string argument): HTTP auth header / MCP roots / session.
- [ ] Rate-limit queueing + fair use — the "25 concurrent, daily budget" problem:
      queue, shed, and budget across many agents sharing one org. **[Claude: Include a priority rule for when the daily budget is nearly spent: which agents and users get the last calls.]**
- [ ] Live observability — cost per agent / user / query; freshness dashboard;
      alerting on quota burn rate.
- [ ] Security review artifacts — audit-log retention, secret handling, token
      scopes, and a data-handling write-up for the pilot's security team. **[Claude: Started in Cycle 1; finish and tailor it per pilot here.]**
- [ ] **[Claude: Self-hosted or customer-VPC deployment — for pilots whose security team won't let a vendor hold their SaaS tokens. This is often the difference between a pilot and a stalled review.]**

**Go-to-market**
- Sign **3 paid pilots**. Route each team's traffic through the gateway and hand
  them their own replay number *and* their live number. **[Claude: Set the pilot price before the first sales call, even a small one, so "paid" is a real test.]**
- Validate pricing: per-source + per-agent (Team) vs. share of measured savings
  (Enterprise). Identify the budget owner in each account.

**Exit gate:** 3 pilots live; ≥1 team states the dollar value of the overages/upgrades
they avoid (value-in-their-words); pricing direction chosen. Kill or pivot if
pilots stall on security review twice. **[Claude: Also 0 cross-user data exposures, verified with real principals.]**

---

## 5. Cycle 3 — Productize the overlay

**Objective:** stop being a one-off gateway; become a repeatable hosted product,
and execute the overlay strategy against the connector long tail.

**Build**
- [ ] **Overlay on an engine** — run the cache/registry/telemetry on Trino or
      DataFusion (and evaluate Steampipe/CData); ~~stop writing our own connectors
      for breadth~~ **[Claude: stop writing our own connectors for databases and lakes. For SaaS APIs, choose between Steampipe plugins (after a licence check), a CData partnership, or 5 to 8 hand-built connectors]**. Check licences (Steampipe is AGPL-3.0) before bundling.
- [ ] Multi-tenant control plane — hosted registry + cache + telemetry; per-tenant
      byte/quota budgets; admin console. **[Claude: Keep the self-hosted option from Cycle 2 alongside it.]**
- [ ] Pricing instrumentation — measured-savings report (per-call/overage dollars
      avoided) that backs the Enterprise "share of savings" tier.
- [ ] Residency + PII controls; drift detection (compare replica hashes vs. source
      of truth and alert — this surfaces the stale duplicate automatically).
- [ ] Free developer tier (CData already offers one) to win the developer motion.

> **Claude's note on the overlay:** Trino and DataFusion are query engines with strong database connectors but few SaaS ones. The SaaS connectors this wedge depends on come from Steampipe (AGPL) or CData (a competitor), so "overlay" doesn't remove the SaaS connector question; it moves it here.

> **Claude's note on drift detection:** In a zero-copy product the only copies are our own cache. If this means checking our cache against the source, it's in scope. If it means finding stale copies elsewhere in the customer's stack, that is a new product, and I'd leave it out.

> **Claude's note on the free tier:** Consider releasing an open-source, local-only version of the MCP server in Cycle 2 instead, to start the developer funnel earlier. This is fork 2 in §7, so it's your call.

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
- [ ] Compliance baseline (SOC 2 scope) and a red-team pass on the cache/auth path. **[Claude: Start SOC 2 readiness in Cycle 3 at the latest. A Type II report needs an observation period of several months (from memory), and pilot security teams will ask for it in Cycle 2.]**
- [ ] **Keep it read-only.** Writes across systems (transactions, retries, approvals)
      stay out — per the report, that's the multi-year trap.

**Go-to-market / exit**
- Enterprise deals; test strategic interest. The report's exit path: Salesforce
  paid ~$8B for Informatica, SAP bought Dremio — the "AI data control plane" is a
  market incumbents are actively buying. Most likely near-term outcomes: plug into
  CData (350 connectors, no cost model), then Starburst/Denodo, or a cloud vendor
  wanting agent-cost governance.

**Exit gate:** net revenue retention > 1; one inbound strategic conversation.
Position the cache/registry/telemetry as separable so it can plug into a buyer.

---

## 7. Decision forks to resolve as we go

1. **Overlay vs. own connectors** — default overlay (§5); if Trino/DataFusion
   integration is heavy, stay read-only standalone on 5–8 hand-built connectors. **[Claude: The sharper fork is for SaaS connectors specifically, since Trino and DataFusion don't supply them. Decide it by the end of Cycle 2.]**
2. **Open-core vs. closed** — open-source the MCP server + registry format + a few
   connectors to win developers (Dremio/CData both did); charge for the hosted
   service, optimizer, SSO, audit, residency.
3. **Savings-share vs. reliability pricing** — where the API bills per call/overage,
   price on savings; where the pain is throttling (no dollar bill), price on
   reliability/audit/residency (per the pricing draft). **[Claude: Decide this per API, not per customer, so one account can be priced both ways.]**

## 8. Definition of done: "go to market"

We are GTM-ready when, with **no query changes by the customer**:

- the gateway cuts a real team's **quota-weighted SaaS calls ≥50%** with **0 stale
  answers** (proven on their own traffic, not ours);
- **3 paying pilots** are live on per-user OAuth with an audit trail;
- **[Claude: **0 cross-user data exposures** across those pilots;]**
- a new team can onboard in **<1 day** via the free developer tier **[Claude: (enterprise onboarding, with admin-approved OAuth and a security review, gets its own target)]**;
- the savings number is reproducible enough to price a **share of measured savings** **[Claude: where the API bills per call or per overage]**.

## 9. [Claude: What this roadmap is missing]

- **[Claude: Team and runway per cycle.** Cycles 2 and 3 add OAuth, self-hosting, a multi-tenant service and SOC 2 work. Name who builds each and how many months of runway each cycle uses.**]**
- **[Claude: Competitor watch.** Starburst has said dollar-based limits are coming, and CData now has a free developer tier. Check both at every cycle gate, since either could close the gap the wedge depends on.**]**
- **[Claude: Name check.** Run a trademark and domain check before anything goes public, as the revised phase 1 plan notes.**]**
- **[Claude: A developer-funnel metric.** The free tier needs its own number (sign-ups to first live query, for example), or Cycle 3's "<1 day onboarding" can't be measured.**]**
