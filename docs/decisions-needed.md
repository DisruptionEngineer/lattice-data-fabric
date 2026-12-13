# Human decisions & actions — single batch point

> This is the one place every decision or action that needs *you* accumulates.
> Reply in a single batch, e.g. `"1: rotate now, 2: yes, 3: $750/mo, …"` and I
> execute everything I can from your answers. I keep building the things that
> need no input regardless — see "Already in motion" at the bottom.

_Last updated: Dec 13, 2026._

---

## A. Blocked on you — only your accounts can do these

1. **Salesforce client_secret rotation** — you pasted the secret in chat; it's low-stakes
   (empty Dev Edition) but rotate it before any production use.
2. **Glama directory** — submit at `glama.ai/mcp/servers/add` (copy ready at
   `docs/outreach-drafts.md` §7). Your login.
3. **MCP Registry** — publish the hosted endpoint. Your login.
4. **Charlie Saunders DM** — draft at `docs/outreach-drafts.md` §5; send from your
   personal LinkedIn (optional).
5. **HN / Reddit** — both karma/age-gated for new accounts; build a little history
   first, or skip. (Show HN currently blocked for new accounts.)

## B. Product / go-to-market decisions (I act once you pick)

1. **Pilot price** — set before the first sales call so "paid pilot" is a real test.
   (e.g. `$500–$2,000/mo` flat, or share-of-measured-savings.)
2. **N = paying-teams target** for Cycle 3's exit gate (e.g. `5`).
3. **Open-core vs. closed** — open-source the MCP server + registry format now to start
   the developer funnel, or keep it closed until pilots land?
4. **Name check** — run a trademark + domain check before going wider ("Lattice" is an
   existing HR brand). I can draft a search list; you confirm the budget for it.

## C. Watch-and-reply (outreach in flight)

- **Sarah Lakzit thread** — your reply is posted; if she responds, paste it and I'll
  draft the follow-up.
- **GitHub issues** — `WYRE-AI/msp-claude-plugins#303` and
  `jeremylongshore/tons-of-skills-marketplace#1994` (a CodeRabbit bot replied).

## D. Decisions that gate the next major builds

The hands-off backlog is now built out (live OAuth, alerting, fair-use + rate-limit
queueing, measured savings, log ingestion, self-host). The remaining major items
each need a decision from **B** first:

- **Engine overlay** (Trino vs. DataFusion vs. Steampipe) — a real product choice.
- **Multi-tenant control plane** — depends on the **N paying teams** target (B2) and
  hosted vs. self-hosted emphasis.
- **Open-core vs. closed** (B3) — gates the free developer tier.
- **SOC 2** — needs a company entity + auditor budget.

---

## Already in motion (no input needed)

- **Log ingestion** — `npm run ingest` converts a prospect's raw logs (agent / gateway /
  vendor / tool-call) into replayable `CaptureEvent` JSONL; `npm run capture` records
  live fetches; `npm run replay` prints the go/no-go number. ✅ shipped this session.
- **Live vendor** — the hosted `lattice-data-fabric.fly.dev/mcp` queries real Salesforce
  (5 seeded accounts) through auto-refreshing OAuth. ✅ live.
- **CI + deploy** — every push builds, runs the full test suite, and auto-deploys to Fly.
