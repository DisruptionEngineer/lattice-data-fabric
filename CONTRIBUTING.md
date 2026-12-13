# Contributing

Lattice is MIT-licensed, open core. The MCP server, source-of-truth registry
format, and connectors are open; the hosted service, optimizer, SSO, audit, and
residency controls are the paid layer.

## Getting started

```bash
npm install
npm run build
npm test          # full self-test (requires no external services)
npm run start:http  # hosted MCP endpoint on :8080
```

## Rules

- **Zero runtime dependencies.** Use Node.js stdlib only (`fetch`, `node:*`); no
  `npm install` runtime packages.
- **Every behavior change gets a self-test check** in `src/test/selftest.ts`. The
  full suite runs in GitHub Actions on every push.
- **Read-only.** The gateway refuses write tools; don't add any tool that mutates
  a source system.
- **Tamper-evidence and PII.** New telemetry goes through the hash-chained audit
  log and PII-redacts query text.

## Layout

- `src/engine/` — SQL parser, planner, executor, cache key
- `src/connectors/` — thin vendor connectors + the declarative engine
- `src/replay/` — capture/ingest/simulate (the savings measurement)
- `src/mcp/` — tool definitions + JSON-RPC dispatch
- `src/billing/`, `src/tenants.ts`, `src/pricing.ts` — control plane + billing
- `config/` — catalog, billing, pricing, tenants, roles, residency, pii, oauth
