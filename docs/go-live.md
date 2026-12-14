# Go-live checklist

*Single source of truth for what's done and what's left to launch. Updated as of
2026-12-13.*

## ✅ Done

- [x] **Product** — built, 58-check self-test, CI on every push (`.github/workflows/ci.yml`)
- [x] **Published** — public repo: github.com/DisruptionEngineer/lattice-data-fabric
- [x] **Wired live** — 10 `mcp__lattice__*` tools running in DeepSeek Harness (verified)
- [x] **Hosted** — Fly.io: `https://lattice-data-fabric.fly.dev/mcp` (streamable HTTP, verified)
- [x] **Custom domain live** — `https://lattice.builduseful.io` (valid cert; MCP + `/status` + `/dashboard` serving; `_fly-ownership` TXT + A record in place)
- [x] **Landing page** — served at the Fly domain root and GitHub Pages
- [x] **Outreach copy** — `docs/launch.md`, `docs/outreach-drafts.md`, `docs/leads.md`
- [x] **LinkedIn post** — posted (public, build-in-public)
- [x] **Quota enforcement** — token-bucket rate limit + 24h budget + priority reserve
- [x] **Authenticated principals** — caller derived from bearer token, not a tool arg
- [x] **Declarative connector engine** — crm/hubspot/stripe as JSON specs
- [x] **Live observability** — `/status` (JSON) + `/dashboard` (HTML) endpoints

## ⏳ Pending — needs a human account (the "only you can press" list)

| Item | Owner | Status |
| --- | --- | --- |
| Create **HN account** + post Show HN (copy ready in `outreach-drafts.md`) | you | account created; post pending |
| Open **2 GitHub issues** (WYRE-AI, jeremylongshore) | me | ✅ [WYRE-AI #303](https://github.com/WYRE-AI/msp-claude-plugins/issues/303), [jeremylongshore #1994](https://github.com/jeremylongshore/tons-of-skills-marketplace/issues/1994) |
| **DM Charlie Saunders** (LinkedIn) | you | copy drafted |
| Reply on **r/salesforce** thread | you | not started |
| Submit to **MCP directories** (MCP Registry, Glama, mcp.so, Smithery) | you | mcp.so ✅; Glama description ready (`outreach-drafts.md §7`); MCP Registry + Smithery pending |
| Register **vendor OAuth apps** (Salesforce/HubSpot/Stripe) | you | when a pilot commits |
| **Name check** (trademark/domain) before serious promotion | you | pending |
| **Fly.io plan** — free tier works but cold-starts; upgrade if traffic warrants | you | optional |

## ▶️ Recommended next steps (in order)

1. **Create the HN account + paste the Show HN** (30s + paste; copy ready).
2. **Open the 2 GitHub issues** — tell me "open them" and I send via `gh` (hands-off).
3. **DM Charlie Saunders** — he literally posts about the exact pain.
4. **Submit to Glama + mcp.so** — the entry JSON is in `launch.md`.

## 🔁 The loop

The moment any log lands (from HN, a DM, an issue reply), drop it here → I run the
offline replay → you hand that team their call-reduction number. That is the first
real, non-synthetic proof the wedge rests on.
