# Change Management Policy — BuildUseful.io

**Owner:** CEO / CISO
**Effective:** [date]
**Review:** annually

## Purpose
Ensure changes to Lattice are made in a controlled, reversible, and audited way.

## Policy
1. **Source of truth.** All code lives in the `DisruptionEngineer/lattice-data-fabric`
   repository; the audit log records runtime changes (e.g., token rotation).
2. **Peer review.** Production changes are made via pull request and reviewed before
   merge.
3. **Automated checks.** Every change runs the full self-test suite in CI before deploy.
4. **Deploy.** Merges to `main` auto-deploy to Fly via GitHub Actions; a failed deploy
   does not replace the running version.
5. **Rollback.** A bad deploy is reverted by `git revert` + redeploy; secrets can be
   rotated (`rotateToken`) without a code change.
6. **Emergency changes.** May bypass review but must be reviewed and documented within
   one business day.

## Evidence
- Git history + pull requests
- CI run logs
- The audit log (runtime changes)

## Review
Reviewed annually; emergency-change practice is checked at review time.
