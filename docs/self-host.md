# Self-hosted / customer-VPC deployment

For pilots whose security team won't let a vendor hold their SaaS tokens. The
gateway is a single read-only process; the only persistent artifact is the audit
log.

## Docker Compose (fastest)

```bash
docker compose up --build
```

- MCP endpoint: `http://localhost:8080/mcp`
- Live dashboard: `http://localhost:8080/dashboard`
- Control plane: `http://localhost:8080/admin`
- Health: `http://localhost:8080/health`

## Kubernetes

```bash
kubectl apply -f deploy/k8s.yaml
```

## Configuration (env)

| Variable | Purpose |
| --- | --- |
| `LATTICE_HOME` | config + data directory |
| `LATTICE_ENDPOINT_<SOURCE_ID>` | point a source at a live vendor (e.g. `LATTICE_ENDPOINT_SALESFORCE`) |
| `LATTICE_SECRET_STORE_URL` / `LATTICE_SECRET_STORE_TOKEN` | Azure Key Vault (or any HTTP secret API) for credentials |
| `LATTICE_OAUTH_PROFILES` / `LATTICE_OAUTH_TOKENS` | OAuth config + tokens (or use the secret store) |
| `STRIPE_SECRET_KEY` / `STRIPE_MOCK` | billing (mock until a real key exists) |
| `LATTICE_AUDIT_LOG` | audit-log path (default `data/audit.jsonl`) |
| `PORT` | HTTP port (default 8080) |

## VPC notes

- **No business data at rest.** Results stream vendor → agent; nothing is written
  to durable storage except the audit log.
- **Read-only.** It requests read-only OAuth scopes and refuses write tools.
- **Air-gapped audit.** Stream `data/audit.jsonl` to your SIEM; every entry is
  hash-chained, so tampering is detectable.
