# Access Control Policy — BuildUseful.io

**Owner:** CEO / CISO
**Effective:** [date]
**Review:** annually

## Purpose
Control who can access Lattice, its control plane, and its data, and ensure access is
granted and removed in a controlled way.

## Policy
1. **Roles.** Access is via three roles — `admin` (full), `operator` (operate + see
   audit), `viewer` (query only) — mapped per principal in `config/roles.json`.
2. **Provisioning.** Access is granted by an admin, recorded, and reviewed quarterly.
3. **Deprovisioning.** Access is removed within one business day of an employee or
   contractor leaving, or a customer offboarding. Cached entries for that principal are
   flushed immediately.
4. **Least privilege.** A user can read only what their own credentials allow in the
   source system; the permission-scoped cache never serves one user's answer to another.
5. **Secrets.** Credentials and OAuth tokens are stored in a secret manager; never in
   code, config files, or logs.
6. **Admin actions.** The control plane (`/admin`) requires the `admin` role and is
   audited.

## Evidence
- `config/roles.json` (role assignments)
- The hash-chained audit log (who did what, when)

## Review
Access is reviewed quarterly; offboarding is verified at review time.
