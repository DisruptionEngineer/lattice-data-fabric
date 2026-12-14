# Go-live checklist

*Single source of truth for what's done and what's left to launch. Updated
2026-12-14.*

## ✅ Done

- **Product** — zero-copy federated SQL, cost-aware permission-scoped cache,
  quota + fair-use + rate-limit queue/shed, authenticated principals, RBAC
  (admin/operator/viewer), live OAuth (PKCE + refresh + rotation) against real
  Salesforce, PII redaction, residency, tamper-evident audit, drift detection.
- **Platform** — multi-tenant control plane + admin console, Stripe billing
  (mock→live, key set as a Fly secret), measured-savings + pricing, self-serve
  onboarding (`/onboard`), recurring processes (daily usage, monthly billing,
  webhook alerting), self-host (docker-compose + K8s), open-source packaging.
- **Trust** — SOC 2 readiness roadmap + full 6-policy set drafted in
  `docs/policies/` (+ approval sheet).
- **Live** — `https://lattice-data-fabric.fly.dev/mcp` and **custom domain
  `https://lattice.builduseful.io`** (valid cert; MCP + `/status` + `/dashboard`
  serving); full self-test green in CI and on the Mac.
- **Outreach** — LinkedIn post live (Sarah Lakzit engaged), mcp.so live (verified +
  featured), 2 GitHub issues open.
- **Branding** — `lattice.builduseful.io` live on a branded subdomain.

## ⏳ Pending — needs a human

| Item | Owner | Status |
| --- | --- | --- |
| **Sign the 6 SOC 2 policies** (`docs/policies/`) | you | starts the observation window |
| **DM Charlie Saunders** | you | linkedin.com/in/charliesaunders, copy drafted |
| **Stripe key write-permissions** — confirm the restricted key can create customers/subscriptions/invoices | you | before first live tenant |
| **First real vendor / customer** (outreach → logs) | you | the wedge's real proof |
| **HN / Reddit** | you | karma-gated for now |

## ▶️ Single most valuable next step

**Sign the 6 policies** — that starts the SOC 2 observation window (the longest
pole), and the product is already live on a branded domain. Then the only
remaining gap is real traffic (outreach).

## 🔁 The loop

The moment any log lands (Charlie DM, an issue reply, HN), run `npm run ingest`
then `npm run replay` to hand that team their call-reduction number — the first
non-synthetic proof the wedge rests on.
