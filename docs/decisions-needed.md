# Human decisions & actions — single batch point

> The one place every decision or action that needs *you* accumulates. Answered
> items are recorded with ✅.

_Last updated: Dec 13, 2026._

---

## Launch decisions (answered)

| # | Decision | Answer | Status |
| --- | --- | --- | --- |
| H1 | Stripe | you have a key to manage the account | 🔶 paste the key value to go live |
| H2 | First vendor | block for now | ✅ parked |
| H3 | SOC 2 | BuildUseful.io — need major help | ✅ roadmap in `docs/soc2-readiness.md`; next: draft policies |
| H4 | Trademark | keep "Lattice" | ✅ recorded |
| H5 | Support | create one | ✅ `builduseful@proton.me` + `/support` page |
| H6 | Domain | `lattice.builduseful.io` | 🔶 add DNS: `A lattice → 66.241.124.210` |

## Blocked on you (account actions)

1. **Stripe key** — paste `sk_test_…` (test first) so I can set `STRIPE_SECRET_KEY`
   and take billing from mock → live.
2. **DNS record** — at your registrar for `builduseful.io`, add:
   `A  lattice  →  66.241.124.210` (then the Fly cert validates and the subdomain
   goes live).
3. **SOC 2 policies** — say "draft the policies" and I produce the full policy-set
   templates (security, access control, incident response, change mgmt, vendor mgmt,
   business continuity) this week; you sign them.
4. **Outreach** — Charlie DM, Sarah/GitHub responses (the source of the first real
   traffic, still blocked on H2).

## Already in motion (no input needed)

- **Product** — complete and live: query, cache, quota/fair-use, RBAC, OAuth, PII,
  residency, control plane, Stripe (mock), self-onboard (`/onboard`), recurring
  processes, alerting.
- **SOC 2** — readiness roadmap done; controls already mapped to the product.
- **CI + deploy** — every push builds, tests, and auto-deploys to Fly.
