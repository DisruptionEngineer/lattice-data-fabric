// Streamable-HTTP MCP transport: the same fabric served over POST /mcp so it can
// be hosted as a service (Docker, any cloud), not just spawned over stdio.

import { createServer, type IncomingMessage } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Fabric } from "./fabric.js";
import { buildTools } from "./mcp/tools.js";
import { createDispatcher } from "./mcp/dispatch.js";
import type { RpcMessage } from "./mcp/protocol.js";
import { createPrincipalResolver } from "./auth.js";
import { roleOf, can } from "./rbac.js";
import { startRecurring } from "./recurring.js";

const PORT = Number(process.env.PORT ?? 8080);

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

async function main(): Promise<void> {
  const fabric = await Fabric.start();

  let landing = "<!doctype html><title>Lattice</title><h1>Lattice</h1>";
  try {
    landing = readFileSync(
      resolve(process.env.LATTICE_HOME ?? process.cwd(), "docs", "index.html"),
      "utf8"
    );
  } catch {
    // minimal fallback; docs/ not present
  }

  const dispatch = createDispatcher({
    name: "lattice-data-fabric",
    version: "0.1.0",
    tools: buildTools(fabric),
    onShutdown: () => fabric.shutdown(),
  });
  const resolver = createPrincipalResolver();
  const isAdmin = (req: IncomingMessage) => can(roleOf(resolver.resolve(req.headers.authorization)), "admin");
  startRecurring(fabric);

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(landing);
      return;
    }

    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, name: "lattice-data-fabric" }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/callback") {
      const code = url.searchParams.get("code") ?? "";
      const err = url.searchParams.get("error") ?? "";
      const state = url.searchParams.get("state") ?? "";
      const source = state.split(":")[0] || "salesforce";
      const page = (title: string, body: string) =>
        `<!doctype html><html><head><meta charset="utf-8"><title>OAuth — ${title}</title></head>` +
        `<body style="font-family:system-ui;background:#0b0f14;color:#e6edf3;padding:40px"><h1>${title}</h1><p>${body}</p></body></html>`;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (err) {
        res.end(page("Error", esc(err)));
        return;
      }
      if (!code) {
        res.end(page("No code", "No authorization code was returned."));
        return;
      }
      void fabric
        .exchangeOAuthCode(source, code)
        .then(() =>
          res.end(page("Connected", `'${esc(source)}' is now connected. Close this tab and return to onboarding.`))
        )
        .catch((e) => res.end(page("Error", esc(e))));
      return;
    }

    if (req.method === "GET" && url.pathname === "/status") {
      void fabric
        .status()
        .then((s) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(s, null, 2));
        })
        .catch((e) => {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: String(e) }));
        });
      return;
    }

    // --- Self-serve onboarding -------------------------------------------------
    if (req.method === "GET" && url.pathname === "/onboard") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(renderOnboard());
      return;
    }

    if (req.method === "POST" && url.pathname === "/onboard/signup") {
      readBody(req)
        .then((body) => {
          const b = JSON.parse(body || "{}") as { id?: string; name?: string; email?: string; plan?: string };
          return fabric.provisionTenant(b.id ?? `t-${Date.now()}`, b.name ?? "", b.email ?? "", b.plan ?? "pilot");
        })
        .then((tenant) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(tenant, null, 2));
        })
        .catch((e) => {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: String(e) }));
        });
      return;
    }

    if (req.method === "GET" && url.pathname === "/onboard/connect") {
      const source = url.searchParams.get("source") ?? "salesforce";
      try {
        const authUrl = fabric.authorizeUrl(source);
        res.writeHead(302, { Location: authUrl });
        res.end();
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(e) }));
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/support") {
      const email = process.env.LATTICE_SUPPORT_EMAIL ?? "builduseful@proton.me";
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>Lattice — support</title></head>` +
          `<body style="font-family:system-ui;background:#0b0f14;color:#e6edf3;padding:40px">` +
          `<h1>Support</h1><p>Email <a href="mailto:${esc(email)}" style="color:#58a6ff">${esc(email)}</a></p>` +
          `<p>For security issues, see <a href="/security" style="color:#58a6ff">SECURITY.md</a>.</p></body></html>`
      );
      return;
    }

    // --- Admin / control plane (admin role required) --------------------------
    if (url.pathname === "/admin" || url.pathname === "/admin/json" || url.pathname.startsWith("/admin/")) {
      if (!isAdmin(req)) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "forbidden: admin role required" }));
        return;
      }
    }

    if (req.method === "GET" && url.pathname === "/admin") {
      try {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderAdmin(fabric.controlPlane()));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<h1>error</h1><pre>${esc(e)}</pre>`);
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/admin/json") {
      try {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(fabric.controlPlane(), null, 2));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(e) }));
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/admin/tenants") {
      readBody(req)
        .then((body) => {
          const b = JSON.parse(body || "{}") as { id?: string; name?: string; email?: string; plan?: string };
          return fabric.provisionTenant(b.id ?? "", b.name ?? b.id ?? "", b.email ?? "", b.plan ?? "pilot");
        })
        .then((tenant) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(tenant, null, 2));
        })
        .catch((e) => {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: String(e) }));
        });
      return;
    }

    const invoiceMatch = url.pathname.match(/^\/admin\/tenants\/([^/]+)\/invoice$/);
    if (req.method === "POST" && invoiceMatch) {
      const id = decodeURIComponent(invoiceMatch[1]);
      readBody(req)
        .then((body) => {
          const b = JSON.parse(body || "{}") as { amountUsd?: number };
          return fabric.invoiceTenant(id, b.amountUsd);
        })
        .then((r) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(r, null, 2));
        })
        .catch((e) => {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: String(e) }));
        });
      return;
    }

    const usageMatch = url.pathname.match(/^\/admin\/tenants\/([^/]+)\/usage$/);
    if (req.method === "POST" && usageMatch) {
      const id = decodeURIComponent(usageMatch[1]);
      readBody(req)
        .then((body) => {
          const b = JSON.parse(body || "{}") as { callsAvoided?: number; dollarsAvoided?: number };
          return fabric.reportTenantUsage(id, b.callsAvoided ?? 0, b.dollarsAvoided ?? 0);
        })
        .then((tenant) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(tenant, null, 2));
        })
        .catch((e) => {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: String(e) }));
        });
      return;
    }

    if (req.method === "GET" && url.pathname === "/dashboard") {
      void fabric
        .status()
        .then((s) => {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(renderDashboard(s));
        })
        .catch((e) => {
          res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
          res.end(`<h1>error</h1><pre>${String(e)}</pre>`);
        });
      return;
    }

    if (req.method === "POST" && url.pathname === "/mcp") {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString()));
      req.on("end", async () => {
        let msg: RpcMessage;
        try {
          msg = JSON.parse(body) as RpcMessage;
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }));
          return;
        }
        try {
          const principal = resolver.resolve(req.headers.authorization);
          const responses = await dispatch(msg, principal);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(responses.length ? responses.map((r) => JSON.stringify(r)).join("\n") : "");
        } catch (e) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: String(e) } }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  server.listen(PORT, () => {
    process.stderr.write(`[lattice] streamable-http MCP listening on :${PORT}/mcp\n`);
  });
}

main().catch((e) => {
  process.stderr.write(`[lattice] fatal: ${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
  process.exit(1);
});

// ---------------------------------------------------------------------------
// Live dashboard (server-rendered HTML from the status snapshot)
// ---------------------------------------------------------------------------

type Status = Awaited<ReturnType<Fabric["status"]>>;

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

function renderDashboard(s: Status): string {
  const rows = s.health.map((h) => {
    const q = s.cost.quota.find((x) => x.source === h.source);
    const b = s.cost.bySource.find((x) => x.source === h.source);
    return `<tr>
      <td>${esc(h.source)}</td>
      <td>${h.ok ? "🟢" : "🔴"}</td>
      <td>${esc(h.latencyMs)}ms</td>
      <td>${q ? `${q.used24h}/${q.dailyLimit}` : "—"}</td>
      <td>${q ? q.remaining : "—"}</td>
      <td>${b ? `${b.cacheHits} hit / ${b.cacheMisses} miss` : "—"}</td>
      <td>${b ? `$${b.estimatedEgressCost.toExponential(1)}` : "—"}</td>
    </tr>`;
  }).join("");

  const freshness = s.freshness.map((f) => `<tr>
    <td>${esc(f.entity)}</td><td>${esc(f.source)}</td>
    <td>${f.status === "fresh" ? "🟢 fresh" : f.status === "stale" ? "🔴 stale" : "⚪ unknown"}</td>
    <td>${f.ageSeconds == null ? "—" : `${f.ageSeconds}s`}</td>
  </tr>`).join("");

  const driftRows = s.drift
    .flatMap((d) =>
      d.divergences.map(
        (x) => `<tr><td>${esc(d.entity)}</td><td>${esc(d.replica)}</td><td>${esc(x.key)}</td><td>${esc(x.field)}</td><td>${esc(x.sourceOfTruth)}</td><td>${esc(x.replica)}</td></tr>`
      )
    )
    .join("");
  const driftSection = driftRows
    ? `<h2>Drift (stale replicas)</h2>
<table><thead><tr><th>entity</th><th>replica</th><th>key</th><th>field</th><th>source of truth</th><th>replica value</th></tr></thead>
<tbody>${driftRows}</tbody></table>`
    : `<h2>Drift</h2><p class="muted">All replicas in sync.</p>`;

  const alertsRows = s.alerts.alerts
    .map(
      (a) => `<tr><td>${a.severity === "critical" ? "🔴" : "🟡"}</td><td>${esc(a.type)}</td><td>${esc(a.message)}</td></tr>`
    )
    .join("");
  const alertsSection = alertsRows
    ? `<h2>Alerts (${s.alerts.count})</h2>
<table><thead><tr><th></th><th>type</th><th>message</th></tr></thead>
<tbody>${alertsRows}</tbody></table>`
    : `<h2>Alerts</h2><p class="muted">No active alerts.</p>`;

  const savingsSection = `<h2>Savings</h2><p class="muted">${s.savings.callsAvoided} calls avoided · $${s.savings.dollarsAvoided.toFixed(4)} in avoided per-call cost</p>`;

  const p = s.pricing;
  const valueLabel =
    p.bill.valueMultiple != null ? `${p.bill.valueMultiple.toFixed(1)}× the price` : "share-of-savings";
  const pricingSection = `<h2>Pricing</h2><p class="muted">plan: ${esc(p.plan.name)} · due: $${p.bill.dueUsd.toFixed(2)}/mo · value delivered: $${p.bill.dollarsAvoided.toFixed(4)} (${valueLabel})</p>`;

  return `<!doctype html><html><head><meta charset="utf-8"><title>Lattice — live</title>
<style>
 body{font-family:system-ui,sans-serif;background:#0b0f14;color:#e6edf3;padding:32px}
 table{border-collapse:collapse;width:100%;margin:12px 0}
 th,td{text-align:left;padding:6px 10px;border-bottom:1px solid #232a35}
 th{color:#8b949e}
 h1{font-size:1.6rem} h2{font-size:1.1rem;margin-top:24px}
 .muted{color:#8b949e}
</style></head><body>
<h1>Lattice — ${esc(s.fabric.name)}</h1>
<p class="muted">principal: ${esc(s.principal)} · api calls: ${s.cost.totals.apiCalls} · cache hit rate: ${(s.cost.totals.cacheHitRate * 100).toFixed(0)}%</p>
<h2>Sources</h2>
<table><thead><tr><th>source</th><th>health</th><th>latency</th><th>quota (24h)</th><th>remaining</th><th>cache</th><th>egress</th></tr></thead>
<tbody>${rows}</tbody></table>
<h2>Freshness</h2>
<table><thead><tr><th>entity</th><th>source</th><th>status</th><th>age</th></tr></thead>
<tbody>${freshness}</tbody></table>
${driftSection}
${alertsSection}
${savingsSection}
${pricingSection}
<h2>Proxy</h2>
<table><thead><tr><th>server</th><th>read-only tools</th></tr></thead>
<tbody>${s.proxy.map((p) => `<tr><td>${esc(p.id)}</td><td>${esc(p.readOnlyTools.join(", "))}</td></tr>`).join("")}</tbody></table>
</body></html>`;
}

function renderAdmin(cp: ReturnType<Fabric["controlPlane"]>): string {
  const rows = cp.rows
    .map(
      (r) => `<tr>
      <td>${esc(r.tenant.id)}</td>
      <td>${esc(r.tenant.name)}</td>
      <td>${esc(r.plan.name)}</td>
      <td>${esc(r.tenant.status)}</td>
      <td>${esc(r.tenant.stripeCustomerId ?? "—")}</td>
      <td>$${r.bill.dueUsd.toFixed(2)}</td>
      <td>${r.usage.callsAvoided}</td>
      <td>$${r.usage.dollarsAvoided.toFixed(4)}</td>
    </tr>`
    )
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><title>Lattice — control plane</title>
<style>
 body{font-family:system-ui,sans-serif;background:#0b0f14;color:#e6edf3;padding:32px}
 table{border-collapse:collapse;width:100%;margin:12px 0}
 th,td{text-align:left;padding:6px 10px;border-bottom:1px solid #232a35}
 th{color:#8b949e}
 h1{font-size:1.6rem} h2{font-size:1.1rem;margin-top:24px}
 input{padding:6px;margin:4px;background:#010409;color:#e6edf3;border:1px solid #30363d;border-radius:6px}
 button{padding:6px 12px;background:#238636;color:#fff;border:0;border-radius:6px;cursor:pointer}
 .muted{color:#8b949e}
</style></head><body>
<h1>Lattice — Control Plane</h1>
<p class="muted">stripe: ${esc(cp.stripe.mode)} · tenants: ${cp.tenants.length}</p>
<h2>Tenants</h2>
<table><thead><tr><th>id</th><th>name</th><th>plan</th><th>status</th><th>stripe customer</th><th>due/mo</th><th>calls avoided</th><th>$ avoided</th></tr></thead>
<tbody>${rows}</tbody></table>
<h2>Provision tenant</h2>
<form id="prov" onsubmit="return provision(event)">
  <input name="id" placeholder="tenant-id" required>
  <input name="name" placeholder="name" required>
  <input name="email" placeholder="email">
  <select name="plan">${cp.pricing.plans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select>
  <button type="submit">Provision</button>
</form>
<p id="msg" class="muted"></p>
<script>
async function provision(e){
  e.preventDefault();
  const f = new FormData(e.target);
  const body = { id: f.get("id"), name: f.get("name"), email: f.get("email"), plan: f.get("plan") };
  const r = await fetch("/admin/tenants", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body) });
  document.getElementById("msg").textContent = r.ok ? "provisioned — reload to see it" : ("error: " + (await r.text()));
  return false;
}
</script>
</body></html>`;
}

function renderOnboard(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Lattice — get started</title>
<style>
 body{font-family:system-ui,sans-serif;background:#0b0f14;color:#e6edf3;padding:32px;max-width:720px;margin:0 auto}
 h1{font-size:1.6rem} h2{font-size:1.1rem;margin-top:0}
 input,select{padding:8px;margin:6px 0;background:#010409;color:#e6edf3;border:1px solid #30363d;border-radius:6px;width:100%;box-sizing:border-box}
 button{padding:8px 16px;background:#238636;color:#fff;border:0;border-radius:6px;cursor:pointer}
 a{color:#58a6ff} code{background:#010409;padding:2px 6px;border-radius:4px}
 .muted{color:#8b949e} .step{border:1px solid #232a35;border-radius:8px;padding:16px;margin:12px 0}
</style></head><body>
<h1>Lattice — get started</h1>
<p class="muted">A read-only MCP gateway that keeps your AI agents inside SaaS API quotas.</p>
<div class="step"><h2>1. Create your workspace</h2>
<form id="signup" onsubmit="return signup(event)">
  <input name="name" placeholder="Company or workspace name" required>
  <input name="email" placeholder="Email">
  <select name="plan"><option value="pilot">Pilot — $500/mo (30 days)</option><option value="enterprise">Enterprise — share of savings</option></select>
  <button type="submit">Create</button>
</form><p id="msg" class="muted"></p></div>
<div class="step"><h2>2. Connect your data source</h2>
<p class="muted">Authorize Lattice to read (never write) your vendor data:</p>
<p><a href="/onboard/connect?source=salesforce">Connect Salesforce</a></p>
</div>
<div class="step"><h2>3. Point your agent at the gateway</h2>
<p class="muted">MCP endpoint <code>/mcp</code> (stdio: <code>npx lattice-data-fabric</code>). You're done — run a query.</p>
</div>
<script>
async function signup(e){
  e.preventDefault();
  const f = new FormData(e.target);
  const body = { name: f.get("name"), email: f.get("email"), plan: f.get("plan") };
  const r = await fetch("/onboard/signup", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body) });
  document.getElementById("msg").textContent = r.ok ? "workspace created — now connect a source" : ("error: " + (await r.text()));
  return false;
}
</script>
</body></html>`;
}
