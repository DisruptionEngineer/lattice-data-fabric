# Incident Response Policy — BuildUseful.io

**Owner:** CEO / CISO
**Effective:** [date]
**Review:** annually

## Purpose
Define how BuildUseful.io detects, responds to, and learns from security incidents.

## Severity
- **Critical** — confirmed compromise of secrets, customer data exposure, or a token
  that can write to a customer's SaaS.
- **High** — cross-user cache exposure, audit-log tampering, or a live credential leak.
- **Medium** — a vulnerability with no known exploit, or a single-source outage.
- **Low** — everything else.

## Response
1. **Contain** (immediately): revoke the affected token/secret, flush the affected
   cache, and disable the affected tenant if needed.
2. **Investigate** (within 24h): establish scope using the audit log.
3. **Notify** — Critical/High incidents are reported to affected customers within 72h
   (or per contract) and to `builduseful@proton.me`.
4. **Remediate** — fix the root cause, then re-enable access.
5. **Post-incident review** (within 5 business days): document what happened and the
   corrective action; this policy is updated if needed.

## Evidence
- The audit log and the post-incident write-up.

## Contact
`builduseful@proton.me` (security) — see `SECURITY.md`.
