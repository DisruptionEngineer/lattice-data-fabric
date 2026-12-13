# [Working name] — the MCP gateway that keeps AI agents inside their SaaS API quotas

*One-pager · Phase 1 "prove the wedge" · draft*

> **Query live. Cache only when it pays, and only within each user's permissions.
> Never serve an answer older than its freshness SLA — and prove it per query.**

## The problem

Teams shipping AI agents against SaaS data (Salesforce, HubSpot, Stripe, Zendesk,
Jira) hit hard limits, not elastic bills. Salesforce Enterprise allows ~100,000
API calls per day and ~1,000 per user license, plus 25 concurrent long-running
requests. Agents that query live burn through that in hours, and the team buys
add-on capacity, upgrades a plan, or blocks the rollout.

## What it is

A drop-in MCP gateway that sits between your agents and your SaaS systems:

- **Answers live, zero-copy** — data streams vendor → agent, never into your storage.
- **Caches only when it pays** — a cost-aware cache that knows each source's egress
  and billing model, and copies only when that's cheaper than re-fetching.
- **Respects permissions** — the cache is keyed per user, so one user's cached
  answer is never shown to another.
- **Proves freshness** — every answer carries an `asOf` time and is bounded by the
  source's freshness SLA.

## How it's measured (not vibes)

| Check | Result (synthetic 5-day replay) |
| --- | --- |
| Quota-weighted call reduction | **60%** (per-user, honest) |
| Answers served older than SLA | **0** |
| Stale-and-wrong answers | **0** |

Same-agent demo (11 identical queries, gateway on vs. off): **vendor API calls
drop from 11 → 3 (~73%)** with zero query changes.

## Why this wins

The cache is only *honest* because the registry knows each source's freshness SLA
and owner — that's the piece the general data-fabric vendors don't tie together.
The moat is the **control point and its telemetry**: whoever sits between agents
and SaaS gets the cost signal, and the cost signal is what you price on.

## Pricing (draft)

- **Developer** — free: one source, limited queries.
- **Team** — per connected source + per active agent.
- **Enterprise** — platform fee + a share of measured savings where the API bills
  per call or per overage.

## The ask

We're looking for **3 pilot teams** running agents against Salesforce, HubSpot or
similar. We'll replay a week of your real traffic offline and hand you the
billable-call-reduction number before you commit anything.
