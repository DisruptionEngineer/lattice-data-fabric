# SOC 2 readiness — BuildUseful.io

*Your company: **BuildUseful.io**. This is the concrete path from "we have a
secure product" to "we can pass a SOC 2 audit and close enterprise pilots."*

---

## 1. What SOC 2 actually is (the 60-second version)

SOC 2 is an **audit report** proving your company *operates* securely — not just
that your code is secure. It's issued by a licensed CPA firm after they test your
**controls** (policies + evidence).

- **Type I** — a snapshot: "these controls exist" (no observation period).
- **Type II** — "these controls worked over a period" (typically 6–12 months).

For the enterprise security teams blocking your pilots, **Type II** is what they
ask for. It takes **6–12 months of observation**, so the clock starts *now*, not
when the first customer demands it.

## 2. What your product already covers (you're ahead of most)

SOC 2 is scored against five "Trust Service Criteria." Here's your standing:

| Criterion | What you already have |
| --- | --- |
| **Security** (the big one) | RBAC, read-only OAuth scopes, secret store, tamper-evident audit, PII redaction, self-host option |
| **Confidentiality** | zero-copy (no data at rest), permission-scoped cache, region pinning |
| **Availability** | health checks, Fly auto-deploy, dashboard, webhook alerting |
| **Processing integrity** | N/A (you don't *process* transactions) |
| **Privacy** | PII redaction, "no business data at rest" |

**The gap is not code — it's governance.** An auditor mostly wants written
policies and *evidence that you follow them*: access reviews, incident response,
change management, vendor management, background checks, business continuity.

## 3. The concrete path (in order)

| Step | What | Who | Rough time |
| --- | --- | --- | --- |
| 1 | **Draft the policy set** (security, access control, incident response, change mgmt, vendor mgmt, BCP) | I draft templates; you sign them as CEO | 1–2 wks |
| 2 | **Pick a compliance tool** — Vanta, Drata, or Secureframe (they automate evidence collection + monitor your stack) | you (they need billing) | 1 wk |
| 3 | **Penetration test** of the gateway + cache/auth path | a firm (or a tool-assisted review) | 2–4 wks |
| 4 | **Begin the observation window** (run the controls, keep the evidence) | both | 6–12 mo |
| 5 | **Type II audit** | CPA firm | 4–6 wks |

**Budget reality:** a compliance tool is roughly **$8k–20k/yr**; a Type II audit is
**$10k–30k**; a pen test **$5k–15k**. Total first year: roughly **$25k–65k**.

## 4. What I can do now (hands-off) vs. what only you can do

**I can do (and will, on request):**
- Draft the full policy-set templates (security policy, access control, incident
  response, change management, vendor management, business continuity).
- Map every SOC 2 control to the specific evidence we already generate (audit log,
  access controls, change history, deployment logs).
- Produce the "controls list" a pilot's security questionnaire asks for.

**Only you can do:**
- Sign the policies (CEO attestation).
- Pay for the compliance tool + auditor + pen test.
- Provide company/legal details (address, officers, background checks).

## 5. Your immediate next action

The single highest-leverage move is **Step 1: get the policy set drafted and signed.**
It's the longest pole and it's free. Tell me "draft the policies" and I'll produce
the full set this week.
