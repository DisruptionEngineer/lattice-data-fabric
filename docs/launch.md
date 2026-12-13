# Launch & solicitation plan

*Goal: get real agent→SaaS traffic (for offline replay) and then 3 pilot teams. The
fastest path to that is inbound visibility (directories + build-in-public) plus a
short outbound funnel to teams already hitting SaaS API limits.*

## What we're asking for, and why it's easy to say yes to

> We built a read-only MCP gateway that keeps AI agents inside SaaS API quotas by
> caching only when it saves money. **Send us one day of your agent→SaaS tool-call
> logs (strip the data first — we only need request metadata + updated-at times),
> and we'll replay it offline and hand you your exact call-reduction number.** You
> keep all data; you get a number in return.

That is the whole funnel: **logs first, live routing later.** It's a 5-minute,
no-risk ask.

## Two tracks

### Track A — Inbound (directories + build-in-public)

| Channel | Effort | Yield |
| --- | --- | --- |
| **MCP directories** — the MCP Registry (registry.modelcontextprotocol.io), Glama, mcp.so, Smithery, PulseMCP | low | developers actively hunting MCP servers — highest intent |
| **Show HN** | low | broad; occasional flood of exactly the right reader |
| **r/mcp, r/ClaudeAI, r/LocalLLaMA** | low | agent builders who hit this pain |
| **X / LinkedIn #buildinpublic** | low, recurring | slow compounding inbound |

### Track B — Outbound (the funnel that converts to logs)

Reach **30** teams running agents against Salesforce/HubSpot/Stripe → **15–20**
conversations → **3–5** log exports → **3** pilots. Find them on LinkedIn/X by
searching `"Salesforce API limit" agent`, `"rate limit" Claude`, `HubSpot MCP quota`.

## Ready-to-paste copy

### Show HN / r/mcp

**Title:** *My Claude Code agent burned a day's Salesforce API quota in 20 minutes — so I built an MCP cache for it*

I kept hitting SaaS API limits with AI agents (Salesforce: 100k calls/day, ~1k per
user license). Copying the data into a warehouse just moved the cost.

So I built **Lattice**: a zero-copy MCP gateway that answers live, caches *only
when it pays* (and only within each user's permissions), and reports per-query cost
+ freshness.

- 11 identical agent queries → **3 vendor API calls (73% fewer)**, zero query changes.
- Offline replay of a 5-day traffic log → **60% quota-weighted call reduction, 0 stale answers**.
- Permission-scoped cache (one user's answer never serves another), tamper-evident audit.

Repo: github.com/DisruptionEngineer/lattice-data-fabric · Live: disruptionengineer.github.io/lattice-data-fabric

**I'm looking for 3 teams running agents against Salesforce/HubSpot/Stripe to replay
a day of their traffic and get their own number.** If you're hitting quotas, comment
or DM — it's a 5-minute offline replay.

### X / LinkedIn

My AI agents kept blowing our SaaS API quotas, so I built a zero-copy MCP gateway
that caches only when it pays. **73% fewer vendor calls, 0 stale answers.**

Looking for 3 teams running agents on Salesforce/HubSpot/Stripe to replay a day of
their traffic and get their own savings number (5 min, offline, you keep your data).

Repo + live demo ↓

### Cold DM (LinkedIn/X/email)

> Saw you mention [SaaS] API limits with agents. I built a read-only MCP gateway
> that caches live SaaS data only when it saves quota (73% fewer calls in our test,
> 0 stale answers). Want me to replay a day of your agent→SaaS traffic offline and
> hand you the number? 5 minutes, you keep all data. Happy to send the repo + a
> 2-min demo first.

## MCP directory entry

```json
{
  "name": "lattice-data-fabric",
  "description": "Zero-copy data fabric: unified federated SQL across vendors, a cost-aware + permission-scoped cache, and offline quota-reduction replay. Keeps AI agents inside SaaS API quotas without copying vendor data.",
  "command": "node",
  "args": ["dist/index.js"],
  "env": { "CRM_API_KEY": "your-secret" }
}
```

## Division of labor (so this doesn't fizzle)

- **You:** post the copy (your HN/Reddit/X/LinkedIn accounts), run `railway login`,
  and talk to the 3 teams that respond.
- **Me:** the deploy, every line of code, and the replay the moment a log lands.

> Note: the old `modelcontextprotocol/servers` GitHub repo is now reference-only; the
> community directory moved to the MCP Registry (web submission) plus third-party
> directories, so submissions there need a logged-in account, not a PR.
