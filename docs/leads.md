# Lead list — teams & people hitting SaaS API limits with agents

*Found via search on 2026-12-13. These are real, public signals of the exact pain the
gateway solves. Reach them with a genuine reply/DM — the copy is in `docs/launch.md`.*

## Warm leads (already in the pain, reachable)

| Lead | Where | Their pain / angle |
| --- | --- | --- |
| **"Salesforce and Claude put together through MCP server"** | [r/salesforce](https://www.reddit.com/r/salesforce/comments/1toscja/) | Actively wiring Salesforce + Claude via MCP, hitting auth/permission errors. Natural user. |
| **"RIP Salesforce API Limits"** — Charlie Saunders | [LinkedIn](https://www.linkedin.com/posts/charliesaunders_rip-salesforce-api-limits-a-lot-of-non-technical-share-7462919932561833986-dZVB/) | Explicitly warns people about Salesforce 24h API limits + Claude pulling all Opps. Direct DM. |
| **Ask HN: HubSpot API design choices** | [Hacker News](https://news.ycombinator.com/item?id=39908514) | Complains about HubSpot 4 rps limit + super-admin-only OAuth (10+ users → useless). Our per-user OAuth is the answer. |
| **"Salesforce API limits getting hit… painful surprise"** | [r/salesforce](https://www.reddit.com/r/salesforce/comments/1domzua/deleted_by_user/) | "forget to cache an api call → painful surprise" — the literal thesis. |

## Partner / collab leads (they already build tools for this pain)

| Lead | Where | Why |
| --- | --- | --- |
| **Intent Solutions** — `@intentsolutionsio/salesforce-pack` | [npm](https://www.npmjs.com/package/@intentsolutionsio/salesforce-pack) | Ships 30 Claude Code Salesforce skills incl. `salesforce-rate-limits`. We complement them (cache layer). |
| **jeremylongshore** — `tons-of-skills-marketplace` | [GitHub](https://github.com/jeremylongshore/tons-of-skills-marketplace) | Same pack, individual author. |
| **WYRE-AI** — `msp-claude-plugins` | [GitHub](https://github.com/WYRE-AI/msp-claude-plugins) | HubSpot Claude Code plugins with rate-limit handling. |
| **Peliqan** — "MCP Rate Limits: A Practical Guide" | [peliqan.io](https://peliqan.io/blog/mcp-rate-limits-guide/) | Writes about exactly our problem (Stripe 100 rps, MEWS 1000/hr). Content/partner. |

## Competitors (confirm the pain, opposite approach)

| Lead | Where | Why |
| --- | --- | --- |
| **Airbyte** — "Salesforce Data for Agentic AI" | [airbyte.com](https://airbyte.com/learn/salesforce-agentic-ai-ready) | Copy-into-warehouse to save quota. Their existence validates the pain; our zero-copy pitch is the foil. |
| **Valo.ai** — "Connected Apps Go Rogue" | [valo.ai](https://valo.ai/blogs/when-connected-apps-go-rogue-a-real-world-salesforce-horror-story) | Salesforce quota horror story; content angle. |

## Recommended first 3 actions

1. **Comment on the r/salesforce MCP thread** — genuinely help with their auth error, then mention the read-only gateway. (Highest-intent, lowest-effort.)
2. **DM Charlie Saunders** on LinkedIn — he literally posts about the exact pain.
3. **Email/issue to Intent Solutions + WYRE-AI** — they build adjacent tools; a "your rate-limits skill + our cache" collab is a natural fit.
