# Getting started — no experience needed

Lattice is a **read-only gateway** that sits between your AI agent and your SaaS
(Salesforce, HubSpot, Stripe, …). It answers queries live, caches only when it
saves you money, and stops your agent from blowing your API quota. You never copy
your data anywhere; it streams straight from the vendor to your agent.

This page takes you from nothing to running in about 5 minutes.

---

## Step 1 — Create your workspace

1. Open **`https://lattice-data-fabric.fly.dev/onboard`**.
2. Enter your **company or workspace name** and **email**, pick a plan, and click **Create**.
   - **Pilot** — $500/month flat, 30 days (the "try it" plan).
   - **Enterprise** — a share of the vendor cost we save you (billed on measured savings).
3. That's it — your workspace is created. You'll be asked to add payment on your
   first invoice (or via the link we email you).

*You don't need to know anything about servers. Your workspace and billing are
managed for you on the **control plane** at `/admin` (admin login only).*

## Step 2 — Connect your data source

1. On the onboarding page, click **Connect Salesforce** (or HubSpot/Stripe when
   those are enabled).
2. Log in to that vendor when prompted and click **Allow**.
3. You'll see **"Connected."** Close that tab and come back.

Lattice requests **read-only** access. It cannot create, change, or delete your
data — it can only read what your own users are already allowed to see.

## Step 3 — Point your agent at the gateway

Two ways, same gateway:

**Hosted (recommended):** give your MCP client this URL
```
https://lattice-data-fabric.fly.dev/mcp
```

**Local (stdio):** run it yourself
```bash
npx lattice-data-fabric
```

Then just ask your agent a normal question about your data. The gateway answers
it through the vendor, live.

## Step 4 — Run your first query

```
"Show me the Accounts with Industry = Technology."
```

The agent calls Lattice's `query` tool, which returns the rows **plus** how much
it cost and whether the answer is fresh. That's the whole product.

---

## What happens automatically (you don't have to do anything)

| Thing | When | What it means for you |
| --- | --- | --- |
| **Token refresh** | before your vendor login expires | you stay connected without re-logging in |
| **Daily usage snapshot** | every 24h | your monthly bill and savings number stay current |
| **Monthly billing** | each month | flat plans auto-invoice; share-of-savings bills your *measured* savings |
| **Alerts** | within ~5 min of a problem | we push a webhook when you're about to blow a quota, a source goes stale, or a replica drifts |

## Your account & billing

- **Dashboard** (`/dashboard`) — live health, quota usage, freshness, and savings.
- **Audit** — every query is recorded tamper-evidently; you can see "what did the
  agent see, and what did it cost" at any time.
- **Payment** — you're billed per your plan; we never touch your SaaS login beyond
  the read-only access you granted in Step 2.

---

## FAQ

**Do you store my data?** No. Data streams vendor → agent; the only copy is a
short-lived, permission-scoped cache that expires in minutes. Nothing is written
to disk except the audit log.

**Can Lattice write to my SaaS?** No. It's read-only and refuses any write.

**What if my user loses access to some records?** The cache is keyed to *who* is
asking, and it expires fast — a permission change is reflected almost
immediately, and we flush the cache on revocation.

**How do I cancel?** Reply to any invoice or email `support`; your workspace stops
billing at the end of the period.

**Who do I contact?** `builduseful@proton.me` (or your assigned support channel).
