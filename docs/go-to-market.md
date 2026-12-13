# Go-to-market — Phase 1: Prove the wedge

*Formulated after reviewing ["Zero-copy data fabric market and value report"](<C:/Users/disru/Downloads/Zero-copy data fabric market and value report.md>) (Dec 13, 2026).*

## 0. Verdict we're acting on

The report's conclusion is adopted, and sharpened one notch further:

> **Do not build a general data fabric. Build the cost + trust guard for AI agents
> reading SaaS data — an MCP gateway that answers live, caches only when it pays,
> keeps agents inside API quotas, and proves per-query what every agent cost.**

Two corrections to the report's framing:

1. The wedge is **cost + trust**, not cost alone. A cost-aware cache is only
   *honest* if it knows the freshness SLA and source of truth — which is exactly
   the registry we already built. Caching stale data to save money is a churn
   machine.
2. The moat is the **control point + telemetry**, not the cache algorithm. Whoever
   sits between agents and SaaS gets the cost signal, and the cost signal is what
   lets you price on measured savings.

## 1. Positioning (the wedge one-liner)

> **Lattice — the MCP gateway that keeps AI agents inside their SaaS API quotas.**
> Query live. Cache only when it pays. Never blow a quota or serve stale data —
> and prove it, per query.

Buyer: the team rolling out agents that is starting to hit API limits or surprise
SaaS bills (Salesforce, HubSpot, Stripe, Zendesk, Jira). The "100,000 API calls
per day, ~1,000 per license" Salesforce limit is the canonical pain.

## 2. Objective & exit criteria (go / no-go)

**Objective:** prove, with a falsifiable number, that the wedge cuts *billable*
SaaS cost for agents without serving stale data — and that at least three teams
will pay to pilot it.

| Criterion | Go bar |
| --- | --- |
| Billable-call reduction | ≥ 50% reduction in **cost/quota-weighted** calls (not raw calls) on a replay of real traffic |
| Freshness | 0 answers older than each source's freshness SLA |
| Pilot demand | ≥ 3 teams commit to a paid pilot or provide a written willingness-to-pay |
| Willingness-to-pay | ≥ 1 team states the dollar value of quota overages they would avoid |

If billable-call reduction < 30% or zero pilot demand, **kill** (this is a
feature incumbents will add, and we won't beat them on breadth).

## 3. Workstreams (3 weeks, 4 people)

The report's checklist is reordered: **measure first, interview second** — because
a week of real traffic is falsifiable and the interviews have selection bias.

### W1 — Instrument & measure (days 0–10, highest priority)
Build the **savings-measurement harness** on top of the existing Lattice cache +
telemetry:
- Capture ≥ 1 day of real agent → SaaS traffic (one API, e.g. Salesforce).
- Replay it twice: cache **off** vs. cache **on**, through Lattice.
- Output: billable-call reduction, $ saved (per-vendor price model), staleness
  compliance, and a per-endpoint breakdown.
- **Artifact:** `dist/...` replay harness + a one-page "we cut calls X%" graph.
- **Precondition:** per-user OAuth passthrough + an audit log (security is the
  #1 MCP blocker at 64%; this is the trust prerequisite, not a later feature).

### W2 — Customer evidence (days 0–14, parallel)
- 3–5 warm intros, then 2–3 teams who will **let us log their traffic** (the
  gating resource is access, not interview count).
- Ask the quota / per-call / staleness questions, but anchor them on observed
  behavior, not recollection.

### W3 — Positioning, demo, decision (days 10–21)
- Convert W1's output into the **"same agent, add gateway" demo**: identical
  agent queries, add Lattice, watch billable calls and cost drop with no code
  change. This is what converts a pilot.
- One-pager + pricing draft (free dev tier → per-connected-source + usage; a
  % of measured savings as the enterprise pitch once telemetry proves it).
- Run the go/no-go.

## 4. What already exists vs. what to build

Our current prototype already covers ~80% of the report's "build a prototype"
ask. The next build is narrow.

| Capability | Status |
| --- | --- |
| Cost-aware cache (egress/cost decision + eviction) | ✅ built (`src/cache.ts`, `src/cost.ts`) |
| Per-query cost telemetry (bytes, API calls, $) | ✅ built (`cost_report`) |
| Source-of-truth registry + freshness SLA | ✅ built (`config/catalog.json`, `src/catalog.ts`) |
| MCP tools (`query`, `cost_report`, `freshness`, `source_of_truth`…) | ✅ built |
| **Replay / savings-measurement harness** | ❌ **build next** |
| **Per-user identity + OAuth passthrough + audit** | ❌ build next (trust prerequisite) |
| Real connectors (Salesforce/Stripe/HubSpot) | ❌ 1–3 thin adapters only |
| Positioning one-pager + "add gateway" demo | ❌ produce this phase |

## 5. Strategic stance on connectors (defuse the biggest weakness)

The report calls the connector long tail "your weakest spot" (CData has 350+
sources, Steampipe 2,000+ tables). The response is to **not compete on breadth**:

- Position the cache + registry + telemetry as an **overlay** that wraps an
  existing federation engine (Trino, DataFusion, Steampipe, CData).
- The `Connector` interface already makes this layer connector-agnostic.
- This turns the flaw into a distribution channel and widens the exit surface:
  plug into CData (most likely — 350 connectors, no cost model), Starburst, or
  Denodo, rather than beat them.

## 6. If the wedge stalls

Fallback wedge (report's "second wedge"): the same cost-aware cache for
**cross-cloud lakehouse reads**, where egress is the cost. Note this is the more
crowded option — Microsoft Fabric already sells a 1–28 day file cache "to cut
egress," and Macaron (SOSP 2024) already proved the approach.

## 7. Risks to watch

1. **Feature-not-company** — Starburst says dollar limits are coming. Mitigation:
   move fast on the SaaS-quota angle (orthogonal to their compute credits) and
   on the control-point telemetry moat.
2. **Copy-camp response** — Fivetran/dbt will argue "copy once, query cheap."
   Counter is freshness + residency + zero-copy total-cost.
3. **Security** — the #1 MCP blocker; a credential leak in a gateway kills the
   company. Passthrough + audit from day one.

## 8. Open questions to resolve this phase

- Which single SaaS API has the most acute quota pain among the 2–3 pilot teams?
- What is the *billable* model (per-call fee? overage? license-tier jump) for that
  API — the metric must track it, not raw calls.
- Is the registry's freshness SLA enough for regulated buyers, or do they require
  an as-of timestamp per source in every answer? (The report flags this; we should
  add `asOf` to `query` results — it's cheap and closes a trust gap.)
