# Security

Report vulnerabilities to **builduseful@proton.me**. Do not open a public issue
for a security-sensitive report.

- **Read-only gateway.** It requests read-only OAuth scopes and refuses write tools.
- **Threat model** — see [docs/security-review.md](docs/security-review.md).
- **Tamper-evident audit** — every entry is hash-chained (`audit_log` exposes
  `verify()`).
- **PII** — audit query text is redacted before it is written.

## Responsible disclosure

We respond within 7 days and acknowledge reporters. Since the gateway can hold
SaaS tokens, treat a token or cache-isolation issue as high severity.
