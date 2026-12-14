# Human decisions & actions — single batch point

> The one place every decision or action that needs *you* accumulates. Answered
> items are recorded with ✅.

_Last updated: Dec 13, 2026 — custom domain `lattice.builduseful.io` is LIVE;
Proton Pass agent access configured (vaults readable)._

---

## Launch decisions (answered)

| # | Decision | Answer | Status |
| --- | --- | --- | --- |
| H1 | Stripe | you have a key to manage the account | ✅ live — restricted key set as a Fly secret (`STRIPE_SECRET_KEY`) |
| H2 | First vendor | block for now | ✅ parked |
| H3 | SOC 2 | BuildUseful.io — need major help | ✅ roadmap in `docs/soc2-readiness.md`; 6 policies drafted — **sign them** |
| H4 | Trademark | keep "Lattice" | ✅ recorded |
| H5 | Support | create one | ✅ `builduseful@proton.me` + `/support` page |
| H6 | Domain | `lattice.builduseful.io` | ✅ live — HTTPS cert valid, app + MCP serving |

## Blocked on you (account actions)

1. **Sign the 6 SOC 2 policies** — a one-page approval sheet is ready at
   `docs/policies/APPROVAL.md`: sign it once to adopt all six (security, access
   control, incident response, change management, vendor management, business
   continuity). Signing starts the SOC 2 observation window.
2. **LinkedIn DM — Charlie Saunders** (`linkedin.com/in/charliesaunders`) — copy in
   `docs/outreach-drafts.md` §5. **No LinkedIn account is in the Proton Pass vaults**
   (checked). Add it to the `Agent Access` vault, or send the DM yourself.
3. **HN Show HN** — the HN ("Ycombinator") account **is** now available in the
   `Agent Access` vault, and the copy is ready. Say "post it" and I'll draft the
   exact title + body for your one-click approval before anything goes live.
4. **Watch the two open GitHub issues** (no replies yet):
   [WYRE-AI #303](https://github.com/WYRE-AI/msp-claude-plugins/issues/303) and
   [jeremylongshore #1994](https://github.com/jeremylongshore/tons-of-skills-marketplace/issues/1994).
5. **Optional:** MCP directory submissions (Glama / Smithery / MCP Registry) — GitHub
   account(s) are in the vault; entry JSON in `docs/launch.md`.

## Already in motion (no input needed)

- **Product** — complete, tested (all checks green), and live at both
  `lattice-data-fabric.fly.dev` and `lattice.builduseful.io`
  (MCP, `/status`, `/dashboard`, `/admin` all up).
- **DNS / custom domain** — ✅ done: `lattice.builduseful.io` A → 66.241.124.210 and
  `_fly-ownership.lattice.builduseful.io` TXT → `app-6zqnq8n` are in place; the
  certificate is valid and the app + MCP endpoint serve over HTTPS.
- **SOC 2** — readiness roadmap + full 6-policy draft + approval sheet done.
- **CI + deploy** — every push builds, tests, and auto-deploys to Fly.
- **Build backlog** — exhausted. Remaining risk is go-to-market, not engineering.

## Credentials now available (Proton Pass agent `dsh-agent`, viewer)

- Vaults: **Build Useful**, **Personal**, **Agent Access**.
- `Agent Access` vault holds: **Cloudflare API token** (covers `builduseful.io` —
  used), **Ycombinator** (HN), **Salesforce**, **Deepseek**, **Resend**, **stoat**.
- `Build Useful` vault also holds: `dash.cloudflare.com`, `github.com` (×4),
  `dashboard.stripe.com`, `x.com` (×2), and others.
- PAT stored locally at `~/.config/proton-pass-agent/pat.env` (0600) for re-auth.

## Non-human work (done today)

- `npm test` → ALL TESTS PASSED (Node v22).
- DNS verified: TXT `_fly-ownership` now propagates (`app-6zqnq8n`); A record correct.
- Custom domain verified live: `/health`, `/status`, `/dashboard`, `/` → 200; MCP
  `initialize` works over `https://lattice.builduseful.io/mcp`.
- Proton Pass CLI authenticated as `dsh-agent`; vault list + share list confirmed.
- GitHub: WYRE-AI #303 (open, 1 CodeRabbit bot comment), jeremylongshore #1994 (open, 0 comments).
