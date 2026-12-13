# Connector expansion: from one source to hundreds

*Written by Claude, Dec 13, 2026, in answer to "we can't be limited to Salesforce, we need to expand the connectors exponentially." Everything here is a proposal; nothing in your roadmap has been changed. Facts marked "unverified" or "my estimate" have not been checked against a source.*

## The short answer

Hand-built connectors grow one at a time. Three layers together can grow much faster, and the first one is the big unlock:

1. **Proxy mode (hundreds of sources, mostly config):** put the gateway in front of the MCP servers that SaaS vendors now run themselves, and apply cache, quota guard, cost tracking and audit to their tool calls.
2. **Declarative connectors (dozens, days each):** a YAML spec per API, generated from the vendor's OpenAPI file where one exists, for the sources where you need SQL, joins and pushdown.
3. **Long-tail engine (thousands of tables):** Steampipe plugins, run as a separate process, after a licence check.

The product's value is the cost and trust layer, not the connector itself. So the goal is to make every new source cost almost nothing to add, and to spend hand-tuning only on the cost models of the top 10 or so APIs.

## 1. Proxy mode: wrap vendors' own MCP servers

Many large SaaS vendors now run official, hosted MCP servers. Checked Dec 13, 2026:

- **Salesforce:** hosted MCP servers generally available since April 29, 2026 for Enterprise Edition and above. OAuth with PKCE, each call runs as the signed-in user with their permissions, and there is a read-only server. ([Salesforce Developers blog](https://developer.salesforce.com/blogs/2026/04/salesforce-hosted-mcp-servers-are-now-generally-available))
- **HubSpot:** remote MCP server generally available since April 13, 2026, read and write, OAuth 2.1 with PKCE. ([HubSpot changelog](https://developers.hubspot.com/changelog/remote-hubspot-mcp-server-is-now-generally-available))
- **Stripe, Atlassian (Jira, Confluence), Notion, Intercom, Slack, Google Workspace, Microsoft Dataverse, Asana, monday.com, Linear, Box, PayPal:** hosted MCP servers listed in a 2026 roundup. ([Rework](https://resources.rework.com/tools/ai-data-infra/best-mcp-servers-for-business-2026); I didn't check each vendor's own page.)

**How it works:** the gateway is an MCP server to the agent and an MCP client to each vendor server. For every tool call it:
- checks and records the user's identity, then calls the vendor with that user's own OAuth token;
- caches read results, keyed by tool + arguments + user, with a freshness limit per tool;
- counts the call against the API's quota profile and queues or refuses when the budget is close;
- writes the audit entry.

**Why it's the unlock:**
- Adding a vendor becomes a config entry (URL, OAuth app, freshness defaults), not a connector to write and maintain. The vendor keeps its own server current.
- The security story gets better: the vendor's server enforces the user's permissions, so the gateway never widens access.
- It matches where buyers already are: teams wiring agents to vendor MCP servers will hit quota, cost and audit problems first.
- Replay gets easier: agents already log MCP tool calls, so Cycle 1 logs can come straight from the agent framework.

**What you give up in proxy mode:**
- No SQL, no cross-source joins and no pushdown. The cache works on tool calls, not queries. Joins stay in layer 2.
- Writes. I'd allow only tools marked read-only in v1 and block the rest, so the "read-only" line in the security packet stays true. Passing writes through can come later, with the cache cleared for anything a write touches.
- Quota accounting is less certain. I couldn't confirm whether Salesforce's hosted MCP calls count against the daily API allocation (unverified). Check this per vendor, because it decides whether proxy mode saves money or only adds audit.

## 2. Declarative connectors for SQL sources

For the sources where joins across systems matter (CRM, billing, support, usually 5 to 10 per customer), replace hand-written connectors with one spec format:

- **Auth:** OAuth type, scopes (read-only by default).
- **Tables:** endpoint, pagination, which filters can be pushed down, primary key, updated-at field.
- **Limits:** rate-limit headers to read, retry rules.
- **Cost profile:** what the API charges or blocks on (daily allocation, per call, concurrency).

Generate a first draft of each spec from the vendor's OpenAPI file, then review it. One engine runs every spec. At a few days per source (my estimate), that's dozens in a quarter rather than a handful.

## 3. Long tail: Steampipe

Steampipe's plugins cover more than 2,000 tables across many APIs, and it now also ships SQLite extensions and standalone export tools. The open-source repository is AGPL-3.0 ([Steampipe README](https://raw.githubusercontent.com/turbot/steampipe/main/README.md)). Licences can differ per plugin, so check each one. Running unmodified plugins as a separate process is the usual low-risk pattern, but get a lawyer's view before offering it in a hosted product.

## Cost profiles that scale with the connectors

Quota-aware caching needs a cost profile per API. Hand-writing hundreds won't scale, so:

- **Default profile:** learned from each response's rate-limit headers, Retry-After values and 429 errors. Every source gets basic quota protection on day one.
- **Tuned profiles:** hand-written and checked against real contracts for the 10 or so APIs that carry most of the spend (Salesforce, HubSpot, Stripe, Zendesk, Jira and so on).

## Measure coverage, not count

"Number of connectors" is what CData leads with (350+), and you won't win on it. The number that sells is **the share of a pilot's agent calls that run through the gateway**. Aim for at least 80% of each pilot's calls covered, by whatever mix of the three layers gets there.

## Where this lands in your roadmap

- **Cycle 1:** build proxy mode for read-only tools and test it against two vendor MCP servers (Salesforce and HubSpot). Ask prospects for MCP tool-call logs. Check per vendor whether MCP calls count against API quotas.
- **Cycle 2:** add the vendor servers your pilots use, and turn on the learned default cost profiles. Move the Salesforce, HubSpot and Stripe connectors to the declarative spec.
- **Cycle 3:** the spec format and the OpenAPI generator replace "stop writing our own connectors for breadth." Steampipe for the long tail, after the licence review.
- **Fork 1 in §7** becomes: proxy mode by default, declarative connectors where joins are needed, Steampipe or CData for the tail.

## Risks

- **Competitors:** CData, Starburst and Denodo can also add a proxy mode, so your lead is the cost and quota layer, not the proxy itself.
- **Vendor terms:** some vendors' terms may restrict caching or third-party gateways. Check each one before launch (unverified).
- **Changing tools:** vendor MCP servers change their tools without notice. Pin versions where vendors allow it, and alert on tool-list changes.
