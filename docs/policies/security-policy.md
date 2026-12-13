# Information Security Policy — BuildUseful.io

**Owner:** CEO / CISO (Disruption Engineer)
**Effective:** [date — set on signing]
**Review:** annually, or after a material change

## Purpose
Define how BuildUseful.io protects its product ("Lattice"), its infrastructure, and
its customers' data.

## Scope
Lattice (a read-only MCP gateway), its hosting (Fly.io), source (GitHub), billing
(Stripe), and secrets (Azure Key Vault / environment).

## Policy
1. **Least privilege.** Every person and system has the minimum access needed; Lattice
   requests read-only OAuth scopes and refuses write operations.
2. **Zero-copy.** Customer business data is never stored; it streams vendor → agent.
   The only persistent artifact is the tamper-evident audit log.
3. **Confidentiality.** Credentials and OAuth tokens are held in a secret manager, never
   in source control. Access tokens auto-rotate before expiry.
4. **Accountability.** Every query is recorded in a hash-chained audit log.
5. **Risk management.** Security risks are triaged by severity and remediated or
   formally accepted by the CEO with a written rationale.
6. **Training.** Anyone with production access acknowledges this policy before access
   is granted.

## Roles
- **CEO / CISO** — owns this policy, approves exceptions, leads incidents.
- **Admins** — operate the control plane; must use the `admin` role and MFA.

## Review
Reviewed annually and after any significant incident or architecture change.
