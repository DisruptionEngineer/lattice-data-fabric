# Human decisions & actions — single batch point

> This is the one place every decision or action that needs *you* accumulates.
> Reply in a single batch. Decided items are recorded below with ✅.

_Last updated: Dec 13, 2026._

---

## A. Blocked on you — only your accounts can do these

1. ✅ **Salesforce client_secret** — *rotate later* (parked; Dev Edition, low stakes).
2. 🔶 **Glama** — you submitted; **mcp.so is live (verified + featured)**, Glama not
   showing yet (likely pending review). Recheck in a day.
3. ❓ **MCP Registry** — login is your **GitHub** account (`DisruptionEngineer`), same
   one that owns the repo. Publish at registry.modelcontextprotocol.io.
4. ✅ **Charlie Saunders DM** — profile: https://www.linkedin.com/in/charliesaunders
   (his "RIP Salesforce API Limits" post). Send the §5 draft from your personal account.
5. ✅ **HN / Reddit** — *gated still*; skip for now.

## B. Product / go-to-market decisions

1. 🟡 **Pilot price** — *cheap but valuable*: I recommend **$500/mo flat** (30-day pilot).
2. ✅ **N = 5** paying teams (Cycle 3 exit gate).
3. ✅ **Open-core** — open-source the MCP server + registry format, *as long as we can
   support it*.
4. ✅ **Name check** — done. "Lattice" is crowded (Degree Inc. holds LATTICE in Class
   042 software for HR; Lattice Labs in Class 009). Different market, so low risk for
   now, but not a defensible brand — plan a rename before serious funding/marketing.

## C. Watch-and-reply (outreach in flight)

- ✅ **Sarah Lakzit** — you'll paste responses; I draft follow-ups.
- ✅ **GitHub issues** — monitor `WYRE-AI/msp-claude-plugins#303` and
  `jeremylongshore/tons-of-skills-marketplace#1994`.

## D. Decisions that gate the next major builds

1. ✅ **Engine overlay** — *defer* until a DB/lake pilot exists; when needed, **DataFusion**
   (Arrow zero-copy, embeds) over Trino (JVM, not zero-copy). SaaS wedge needs none of
   it yet — proxy + declarative already cover SaaS.
2. ✅ **Multi-tenant control plane** — *yes*, and keep self-hosted alongside.
3. 🟡 **Free developer tier** — *uncertain* (parked; revisit after open-core ships).
4. 🟡 **SOC 2** — *we'll work on that* later (needs company entity + auditor).

---

## Already in motion (no input needed)

- **Log ingestion** — `npm run ingest` / `capture` / `replay` (agent · gateway · vendor · tool-call).
- **Live vendor** — `lattice-data-fabric.fly.dev/mcp` queries real Salesforce (auto-refreshing OAuth).
- **Alerting + fair-use + measured savings** — `/status` + `/dashboard`.
- **CI + deploy** — every push builds, tests, and auto-deploys to Fly.
