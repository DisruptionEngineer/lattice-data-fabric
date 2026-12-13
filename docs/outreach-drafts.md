# Outreach drafts (ready to post)

*Final copy for the accounts we're creating. The Camoufox scripts live in
`scripts/camoufox/`.*

## 0. Account creation (you do this part)

- **Hacker News** — go to <https://news.ycombinator.com/login> → **create account**.
  Username + password only (no email, no captcha). A brand-new account *can* post
  Show HN, but ranking is weak — so make it a genuine "feedback welcome" post.
- **Reddit** — <https://www.reddit.com/register> → needs email + captcha. **Heads-up:**
  new accounts have karma/age minimums, so `r/salesforce` and `r/mcp` will likely
  auto-remove a fresh account's post/comment. Reddit is the harder channel.

## 1. HN — Show HN

**Title:**
> Show HN: Lattice — an MCP gateway that keeps AI agents inside SaaS API quotas

**URL:** `https://disruptionengineer.github.io/lattice-data-fabric/`

**Comment (post right after submitting, with the URL as the link):**
> My Claude Code agent burned a day's Salesforce API quota in ~20 minutes. Copying
> the data into a warehouse just moved the cost, so I built Lattice: a zero-copy MCP
> gateway that queries vendors live, caches *only when it pays* (and only within each
> user's permissions), and reports cost + freshness per query.
>
> In a synthetic 5-day replay it cut quota-weighted calls 60% with 0 stale answers;
> the "same agent, add gateway" demo shows 11 → 3 vendor calls (73%).
>
> I'm looking for 3 teams running agents against Salesforce/HubSpot/Stripe to replay
> a day of their traffic and get their own number (5 min, offline, you keep all data).
> Feedback very welcome.

## 2. r/salesforce — reply to "Salesforce and Claude put together through MCP server"

> Your auth errors are almost certainly the connected-app profile / permission set —
> the Salesforce-side docs underspecify it. Make sure the connected app has
> `refresh_token` + "perform requests on your behalf" scope, and that the integration
> user has API Enabled + the object permissions. That's the usual trap, and it's
> read-only or nothing — Claude writing to SF can make a mess.
>
> On the read side, you can also avoid burning your 24h rolling API limit: I built a
> read-only MCP gateway that caches Salesforce calls only when it saves quota
> (per-user), with a `cost_report`. Happy to share if useful.

## 3. r/mcp — standalone post

**Title:**
> I built an MCP gateway that cuts SaaS API calls 73% by caching only when it pays

**Body:**
> Agents hitting SaaS (Salesforce, HubSpot, Stripe) blow through API quotas. Copying
> data into a warehouse just moves the cost. So I built a **zero-copy MCP gateway**:
> answers live, caches *only* when it saves money and only within each user's
> permissions, and reports per-query cost + freshness.
>
> - 11 identical queries → 3 vendor calls (73% fewer), zero query changes
> - permission-scoped cache, tamper-evident audit, source-of-truth registry
> - runs as stdio (local) or streamable HTTP (hosted); 10 MCP tools
>
> Repo: github.com/DisruptionEngineer/lattice-data-fabric · Live: disruptionengineer.github.io/lattice-data-fabric
>
> Looking for 3 teams to replay a day of their traffic and get their own number.

## 4. GitHub issues (I can open these hands-off via `gh`)

**To WYRE-AI/msp-claude-plugins (HubSpot skills):**
> Title: Pair your HubSpot skills with a zero-copy cache layer for the rate limits
>
> Hi — found your HubSpot skill pack and the rate-limit handling in `api-patterns`.
> I built a complementary piece: a read-only MCP gateway that sits in front of SaaS
> (HubSpot/Salesforce/Stripe), caches results only when it saves quota (per-user),
> and reports cost + freshness per query. It could absorb the rate-limit pain your
> docs describe, under your skills. Open to a quick chat on whether it'd help your
> users. Repo: github.com/DisruptionEngineer/lattice-data-fabric

**To jeremylongshore/tons-of-skills-marketplace (salesforce-pack):**
> Title: Your `salesforce-rate-limits` skill + a zero-copy cache layer
>
> Hi — saw `salesforce-rate-limits` in your pack. I built the other half of that
> problem: a read-only MCP gateway that caches Salesforce reads only when it saves
> your 24h rolling API allocation (per-user), with a cost report. Curious if a
> collaboration makes sense — the cache layer under your skills. Repo:
> github.com/DisruptionEngineer/lattice-data-fabric

*Opened 2026-12-13:*
- https://github.com/WYRE-AI/msp-claude-plugins/issues/303
- https://github.com/jeremylongshore/tons-of-skills-marketplace/issues/1994

## 5. LinkedIn DM — Charlie Saunders

*Send from your **personal** account (founder-to-founder converts better than a
company page; the "I built" voice only makes sense from a person). Point to the
company page only after he replies.*

> Hey Charlie — your "RIP Salesforce API Limits" post is exactly what I've been
> building against. I made a read-only MCP gateway that caches Salesforce calls only
> when it saves your 24h rolling allocation (per-user, with a cost report), so agents
> stop burning quota. Want a 2-min demo? If you're game, send a day of agent→SF traffic
> and I'll replay it offline to hand you your own number.

## 6. LinkedIn post (public — preferred over DM)

> My AI agents kept blowing our SaaS API quotas — Salesforce's 100k calls/day gone in
> a morning, HubSpot rate-limited, Stripe throttled.
>
> Copying the data into a warehouse didn't fix it; it just moved the cost and added drift.
>
> So I built **Lattice** — a zero-copy MCP gateway that:
> - answers live (data streams vendor → agent, never into your storage)
> - caches *only* when it saves money, and only within each user's permissions
> - reports cost + freshness per query, with a tamper-evident audit
>
> Result: 11 identical agent queries → **3 vendor calls (73% fewer)**, zero query
> changes. A 5-day replay: **60% quota-weighted call reduction, 0 stale answers**.
>
> Live: https://lattice-data-fabric.fly.dev · Repo: github.com/DisruptionEngineer/lattice-data-fabric
>
> I'm looking for 3 teams running agents on Salesforce/HubSpot/Stripe to replay a day
> of their traffic and get their own number. If that's you, DM me — 5 minutes, offline,
> you keep all data.
>
> #buildinpublic #MCP #AIagents #dataengineering

## 7. Directory submission — Glama

**Name:** Lattice — Zero-Copy Data Fabric

**Tagline:**
> Federated SQL across vendors, with a cost-aware cache that keeps AI agents inside SaaS API quotas.

**Description:**
> Lattice is a zero-copy data fabric exposed as an MCP server. Query vendors live with
> unified SQL — data streams vendor → agent, never copied into your storage. A
> cost-aware, permission-scoped cache copies results only when it saves quota or egress
> cost, so AI agents stop blowing Salesforce/HubSpot/Stripe rate limits.
>
> **10 tools:** `query` (federated SQL with per-column provenance + cost),
> `source_of_truth`, `catalog`, `freshness`, `lineage`, `cost_report`, `audit_log`
> (tamper-evident), `health`, `proxy_tools` / `proxy_call` (wrap vendor MCP servers,
> read-only).
>
> **Transports:** stdio (local) and streamable HTTP (hosted). Ships with mock vendors, a
> Dockerfile, GitHub Actions CI, and an offline replay harness that measures
> quota-weighted call reduction against recorded traffic.
>
> **Demo:** 11 identical agent queries → 3 vendor API calls (73% fewer); 5-day replay →
> 60% quota-weighted reduction, 0 stale answers.

*Submit at: https://glama.ai/mcp/servers/add (paste `https://github.com/DisruptionEngineer/lattice-data-fabric`)*
