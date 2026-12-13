# Publishing checklist

Everything below takes minutes; the repo is already build- and commit-ready.

## 1. Push to GitHub

```bash
cd data-fabric
git remote add origin https://github.com/<you>/<repo>.git   # create an empty repo first
git push -u origin main
```

## 2. Copy the demo token file (optional)

The demo vendors accept any bearer token or none, so nothing is required. To
exercise per-principal token injection:

```bash
cp config/tokens.example.json config/tokens.json
```

(`config/tokens.json` is gitignored; never commit real tokens.)

## 3. Submit to an MCP directory

Drop this entry into the registry of your choice (modelcontextprotocol/servers,
mcp.so, Glama, Smithery, etc.):

```json
{
  "name": "lattice-data-fabric",
  "description": "Zero-copy data fabric as an MCP server: a source-of-truth registry, unified federated SQL across vendors, a cost-aware + permission-scoped cache, and an offline quota-reduction replay. Keeps AI agents inside SaaS API quotas without copying vendor data.",
  "command": "node",
  "args": ["dist/index.js"],
  "env": { "CRM_API_KEY": "your-secret" }
}
```

One-line blurb:

> **Lattice** is the MCP gateway that keeps AI agents inside their SaaS API quotas
> — query live, cache only when it pays, never serve stale data, and prove it per query.

## 4. Before serious promotion (not blocking a first publish)

- **Name check** — "Lattice" collides with an existing HR software brand. Run a
  trademark/domain check and rename before paid/enterprise promotion.
- **Demo video** — record a 2-minute `npm run demo` + `npm run gateway` screen cast.
- **Competitor re-check** — confirm CData/Starburst haven't shipped cost-aware quota
  caching (they're the closest).
