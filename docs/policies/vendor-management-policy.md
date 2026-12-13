# Vendor Management Policy — BuildUseful.io

**Owner:** CEO / CISO
**Effective:** [date]
**Review:** annually

## Purpose
Manage the risk from third-party services that BuildUseful.io depends on.

## Vendor inventory
| Vendor | Purpose | Data handled | Reviewed |
| --- | --- | --- | --- |
| Fly.io | hosting | gateway process, audit log | annually |
| Stripe | billing | customer + subscription + invoice | annually |
| GitHub | source + CI | code (no secrets) | annually |
| Azure Key Vault | secrets | credentials / OAuth tokens | annually |
| (vendor connectors) | read-only data | none at rest | per pilot |

## Policy
1. **Inventory.** The table above is the complete vendor list; additions require CEO
   approval and are added here.
2. **Least data.** Vendors receive only what they need; no customer business data is
   stored with a vendor (zero-copy).
3. **Secrets.** No secret is stored in a vendor's code-hosting or CI environment in
   plaintext.
4. **Review.** Each vendor's security posture (SOC 2 report, breach history) is reviewed
   annually; a vendor that cannot meet our bar is replaced.

## Evidence
This document, updated at each review.
