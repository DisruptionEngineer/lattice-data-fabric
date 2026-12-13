# Business Continuity & Disaster Recovery Policy — BuildUseful.io

**Owner:** CEO / CISO
**Effective:** [date]
**Review:** annually

## Purpose
Ensure Lattice can be restored and resume service after an outage or disaster.

## Objectives
- **RTO (recovery time objective):** 24 hours.
- **RPO (recovery point objective):** no customer business data is at risk (zero-copy);
  the only recoverable state is configuration + code + the audit log.

## Policy
1. **Code is the recovery artifact.** The repository is the source of truth; a full
   rebuild is `git clone && docker compose up --build` (or `fly deploy`).
2. **Configuration.** Catalog, billing, pricing, tenants, and roles are versioned in
   `config/`; secrets are in Azure Key Vault (reproducible from there).
3. **Audit log.** The hash-chained audit log is the compliance record; it is backed up
   (Fly volume / exported) and retained per the retention schedule.
4. **Restore procedure.** (1) restore secrets from the vault, (2) redeploy from source,
   (3) reconnect vendor OAuth (tokens auto-refresh), (4) verify `/health` and run a test
   query.
5. **Testing.** The restore procedure is tested at least annually (a "tabletop" run).

## Evidence
- Test logs of the annual restore drill.
