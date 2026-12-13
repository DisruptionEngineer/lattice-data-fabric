# Launch readiness & daily-operations plan

*CEO pass. This is the full picture of what stands between today and a product a
stranger can onboard themselves, pay for, and run day-to-day without us.*

---

## 1. What is already done (the product core)

| Area | Status |
| --- | --- |
| Zero-copy federated SQL, source-of-truth registry, cost-aware cache | ✅ |
| Authenticated principals + RBAC (admin/operator/viewer) | ✅ |
| Live OAuth (PKCE + refresh + rotation) against real Salesforce | ✅ |
| Quota enforcement + fair-use + rate-limit queue/shed | ✅ |
| Live observability + alerts (quota burn-rate, freshness, drift) | ✅ |
| Measured-savings + pricing + Stripe billing (mock→live key flip) | ✅ |
| Multi-tenant control plane + admin console + RBAC-gated endpoints | ✅ |
| PII redaction + residency + tamper-evident audit | ✅ |
| Self-host (docker-compose, K8s) + open-source packaging | ✅ |

**The engine is complete.** What remains is *launch* (making a stranger able to
buy and use it) and *daily operation* (making it run without us).

---

## 2. Remaining gaps, by category

### A. Self-serve onboarding (today: manual, not a product)
A new user currently cannot sign up, connect a vendor, or pay without us. The gap:
- **Sign-up → plan → payment** — needs a web flow (Stripe Checkout).
- **Connect a vendor** — needs a self-serve OAuth flow (authorize → code → token).
- **"Is it working?"** — needs an onboarding status page.

### B. Launch blockers (need the human)
1. **Stripe live account + keys** — to actually collect money (mock today).
2. **First real vendor connection** — a customer's Salesforce/HubSpot/Stripe admin approves our OAuth app (outreach).
3. **SOC 2 Type II** — company entity + auditor; months of observation.
4. **Trademark** — "Lattice" is crowded; rename before funding/marketing.
5. **Custom domain / DNS** (optional) — `app.lattice.<tld>` instead of the Fly URL.

### C. Daily operation (today: dashboard-only, no push)
- **Proactive alerting** — alerts exist but only in the dashboard; no email/webhook push.
- **Recurring billing** — Stripe auto-bills flat subscriptions, but metered
  (share-of-savings) usage must be reported monthly.
- **Usage reporting** — no scheduled daily/weekly summary to the customer.

### D. Recurring processes (must run without us)
| Process | Cadence | Status |
| --- | --- | --- |
| OAuth token refresh | before expiry | ✅ automatic |
| Quota window reset | rolling 24h | ✅ automatic |
| Daily usage snapshot | daily | ❌ build |
| Monthly metered billing → Stripe | monthly | ❌ build |
| Alert notify (webhook) | on threshold | ❌ build |

---

## 3. Task categorization — human vs. not

### Needs a human (I ask once, in a batch)
| # | Task | Why it's yours |
| --- | --- | --- |
| H1 | Create a **Stripe account** and hand me the test/live keys | payment account |
| H2 | **First vendor connection** — a real customer approves the OAuth app | their SaaS admin |
| H3 | **SOC 2** — engage an auditor + company entity | legal/org |
| H4 | **Trademark rename** — pick a new name (or confirm keeping "Lattice" for now) | brand decision |
| H5 | **Support channel** — email/Slack for users to reach you | your inbox |
| H6 | **Custom domain** (optional) — buy `app.<tld>` + point DNS | your registrar |

### Does NOT need a human (I build now)
| Task | Deliverable |
| --- | --- |
| N1 | Self-serve onboarding web flow (`/onboard`: sign-up → plan → vendor → status) |
| N2 | Recurring-process runner (daily usage snapshot, monthly metered billing, alert notify) |
| N3 | Webhook alert notifier (proactive push) |
| N4 | Zero-experience end-user onboarding guide (`docs/onboarding.md`) |

---

## 4. Batched questions (answer once)

```
H1 Stripe:     [I'll create one / here are the keys]
H2 first vendor: [I'll line one up / block for now]
H3 SOC 2:      [engage auditor / defer]
H4 trademark:  [keep "Lattice" for now / I'll suggest names]
H5 support:    [use builduseful@proton.me / other: ___]
H6 domain:     [skip / I want app.___.com]
```

Anything left blank stays parked here and I keep building the rest.
