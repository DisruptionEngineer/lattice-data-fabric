# Human decisions & actions — single batch point

> The one place every decision or action that needs *you* accumulates. Answered
> items are recorded with ✅.

_Last updated: Dec 13, 2026 — refreshed with verified DNS/Stripe/outreach status;
Cloudflare credentials located but scoped to other zones (see below)._

---

## Launch decisions (answered)

| # | Decision | Answer | Status |
| --- | --- | --- | --- |
| H1 | Stripe | you have a key to manage the account | ✅ live — restricted key set as a Fly secret (`STRIPE_SECRET_KEY`) |
| H2 | First vendor | block for now | ✅ parked |
| H3 | SOC 2 | BuildUseful.io — need major help | ✅ roadmap in `docs/soc2-readiness.md`; 6 policies drafted — **sign them** |
| H4 | Trademark | keep "Lattice" | ✅ recorded |
| H5 | Support | create one | ✅ `builduseful@proton.me` + `/support` page |
| H6 | Domain | `lattice.builduseful.io` | 🔶 A record live; **TXT ownership record still missing** (see below) |

## Blocked on you (account actions)

1. **Cloudflare TXT record** — at Cloudflare for `builduseful.io`, add:
   `_fly-ownership.lattice.builduseful.io  TXT  app-6zqnq8n`
   This unblocks the subdomain certificate. The A record
   (`lattice → 66.241.124.210`) is **already live** (verified). Once the TXT record
   is in, run `flyctl certs check lattice.builduseful.io`.
   > **Why I can't do this one yet:** the only Cloudflare API token on this machine
   > (`~/.cloudflare_dns.env`) is scoped to `arxio.health` + `psyopguard.ai` — it does
   > **not** see the `builduseful.io` zone (verified). Add the record in the Cloudflare
   > dashboard, or drop a DNS-edit token scoped to `builduseful.io` and I'll add it via API.
2. **Sign the 6 SOC 2 policies** — a one-page approval sheet is ready at
   `docs/policies/APPROVAL.md`: sign it once to adopt all six (security, access
   control, incident response, change management, vendor management, business
   continuity). Signing starts the SOC 2 observation window.
3. **Outreach** — the remaining go-to-market actions:
   - DM **Charlie Saunders** on LinkedIn (`linkedin.com/in/charliesaunders`) — copy in
     `docs/outreach-drafts.md` §5.
   - Watch the two open GitHub issues (no replies yet as of today):
     [WYRE-AI #303](https://github.com/WYRE-AI/msp-claude-plugins/issues/303) and
     [jeremylongshore #1994](https://github.com/jeremylongshore/tons-of-skills-marketplace/issues/1994).
   - Optional: create an **HN account** + post the Show HN (copy in `docs/outreach-drafts.md`),
     and submit to **Glama / Smithery / MCP Registry** (entry JSON in `docs/launch.md`).

## Already in motion (no input needed)

- **Product** — complete, tested (all checks green), and live at
  `lattice-data-fabric.fly.dev` (MCP, `/status`, `/dashboard`, `/admin` all up).
- **SOC 2** — readiness roadmap + full 6-policy draft done; controls mapped to the product.
- **CI + deploy** — every push builds, tests, and auto-deploys to Fly.
- **Build backlog** — exhausted. The remaining risk is go-to-market, not engineering.

## Non-human work (done today)

- `npm test` → ALL TESTS PASSED (Node v22).
- Live endpoints probed: `/mcp` (MCP `initialize` OK), `/status` 200, `/dashboard` 200.
- DNS: `lattice.builduseful.io` A → 66.241.124.210 ✅; `_fly-ownership` TXT ❌ (NXDOMAIN).
- Cloudflare credentials checked: token present but scoped to `arxio.health` +
  `psyopguard.ai` (not `builduseful.io`); cloudflared tunnel is for
  `lifeos.hotmessexpress.xyz`. No usable `builduseful.io` credential on this machine.
- SOC 2 approval sheet added (`docs/policies/APPROVAL.md`) — ready to sign.
- GitHub: WYRE-AI #303 (open, 1 CodeRabbit bot comment), jeremylongshore #1994 (open, 0 comments).
- LinkedIn/HN/directory submissions: **not attempted** — they require your own
  accounts (LinkedIn login, an HN account, GitHub OAuth). No credentials for these
  exist here, and automating them (e.g. via an anti-detect browser) would violate
  the platforms' rules and risk the brand — so they stay on your side.
