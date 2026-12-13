// Self-test: exercises the federation engine directly, then boots the compiled
// server as a subprocess and drives it over the real MCP stdio protocol.

import { spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Fabric } from "../fabric.js";
import { AuditLog } from "../audit.js";
import { OAuthClient, OAuthTokenVault } from "../oauth.js";
import { QuotaManager } from "../quota.js";
import { createPrincipalResolver } from "../auth.js";
import { DeclarativeConnector, loadDeclarativeSpec } from "../connectors/declarative.js";
import { EnvSecretStore, HttpSecretStore } from "../secrets.js";
import { StripeClient } from "../billing/stripe.js";
import { computeBill } from "../pricing.js";
import { roleOf, can } from "../rbac.js";
import { maskPii, isSensitiveField } from "../pii.js";
import { residencyReport } from "../residency.js";
import { generateTraffic } from "../replay/generate.js";
import { loadBilling } from "../replay/billing.js";
import { simulate } from "../replay/simulate.js";
import { captureFromFabric } from "../replay/capture.js";
import { ingestGatewayLogs, normalizeToCaptureEvent, ingestAgentToolCalls } from "../replay/ingest.js";
import { buildTools } from "../mcp/tools.js";

let failures = 0;

function check(name: string, cond: boolean, detail?: unknown): void {
  if (cond) {
    console.log(`  PASS  ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${name}${detail !== undefined ? " -> " + JSON.stringify(detail) : ""}`);
  }
}

async function engineTests(): Promise<void> {
  console.log("== Engine tests ==");
  const fabric = await Fabric.start();

  const sot = fabric.sourceOfTruthInfo("customer");
  check("customer source of truth = crm", sot.sourceOfTruth.id === "crm", sot.sourceOfTruth);
  check(
    "stale replica registered = billing.customer_snapshot",
    sot.replicas.some((r) => r.source === "billing" && r.resource === "customer_snapshot"),
    sot.replicas
  );

  const q1 = await fabric.query("SELECT id, name, region FROM customer WHERE region = 'EMEA'");
  check("EMEA customers = 2 rows", q1.rowCount === 2, q1.rows);
  check("predicate pushed to CRM", q1.plan.steps[0]?.pushedPredicate !== null, q1.plan.steps[0]);
  check("rows served from crm (source of truth)", q1.provenance[0]?.source === "crm", q1.provenance);

  // The stale copy holds alice.old@acme.com; the fabric must return the fresh CRM value.
  const q2 = await fabric.query("SELECT id, email FROM customer WHERE id = 1");
  check("Alice email is the fresh CRM value", q2.rows[0]?.email === "alice@acme.com", q2.rows);

  const q3 = await fabric.query(
    "SELECT customer.name, order.amount, order.status FROM order JOIN customer ON order.customer_id = customer.id WHERE order.status = 'paid'"
  );
  check("paid orders join = 6 rows", q3.rowCount === 6, q3.rows);
  check(
    "federated across billing + crm",
    q3.provenance.length === 2 &&
      q3.provenance.some((p) => p.source === "billing") &&
      q3.provenance.some((p) => p.source === "crm"),
    q3.provenance.map((p) => p.source)
  );
  const custStep = q3.plan.steps.find((s) => s.entity === "customer");
  check("customer fetched via join-key pushdown", custStep?.joinKeyPushdown !== null, custStep);

  const q4 = await fabric.query(
    "SELECT customer.name, product.name, order.amount FROM order JOIN customer ON order.customer_id = customer.id JOIN product ON order.product_id = product.id WHERE order.status = 'paid'"
  );
  check("3-way federated join = 6 rows", q4.rowCount === 6, q4.rows);
  check("3 sources involved", q4.provenance.length === 3, q4.provenance.map((p) => p.source));

  // Cost-aware cache: an identical SaaS query should hit the cache the second time.
  const q1b = await fabric.query("SELECT id, name, region FROM customer WHERE region = 'EMEA'");
  check("identical CRM query is a cache hit", q1b.provenance[0]?.cacheHit === true, q1b.provenance[0]);

  const cost = fabric.costReport();
  check("cache hit rate > 0", cost.cache.hitRate > 0, cost.cache);
  check("estimated egress cost tracked", cost.totals.estimatedEgressCost >= 0, cost.totals);

  const health = await fabric.health();
  check("all sources healthy", health.every((h) => h.ok), health);

  // --- Salesforce thin connector + asOf ---
  const sf = await fabric.query("SELECT Id, Name, Industry FROM account WHERE Industry = 'Technology'");
  check("salesforce: Technology accounts = 2", sf.rowCount === 2, sf.rows);
  check("salesforce: served from salesforce source", sf.provenance[0]?.source === "salesforce", sf.provenance);
  check("query result carries asOf per source", typeof sf.provenance[0]?.asOf === "string", sf.provenance[0]?.asOf);

  // --- Permission-scoped cache: per-user isolates, shared is the ceiling ---
  const acctQ = "SELECT Id, Name FROM account WHERE Industry = 'Technology'";
  const a1 = await fabric.query(acctQ, { principal: "alice" });
  const a2 = await fabric.query(acctQ, { principal: "alice" });
  const b1 = await fabric.query(acctQ, { principal: "bob" });
  check("per-user: alice 2nd call is a cache hit", a2.provenance[0]?.cacheHit === true, a2.provenance[0]);
  check("per-user: bob does NOT reuse alice's entry", b1.provenance[0]?.cacheHit === false, b1.provenance[0]);

  const acctQ2 = "SELECT Id, Name FROM account WHERE Industry = 'Media'";
  await fabric.query(acctQ2, { principal: "alice", cacheScope: "shared" });
  const b2 = await fabric.query(acctQ2, { principal: "bob", cacheScope: "shared" });
  check("shared: bob reuses alice's entry (ceiling)", b2.provenance[0]?.cacheHit === true, b2.provenance[0]);

  // Adversarial: a spoofed `principal` in the tool args is ignored — the caller is
  // whatever the transport authenticated, never a tool argument.
  const qTool = buildTools(fabric).find((t) => t.name === "query")!;
  const spoofed = (await qTool.handler({ sql: "SELECT Id, Name FROM account LIMIT 1", principal: "spoofed" }, { principal: "bob" })) as { principal: string };
  check("adversarial: tool arg 'principal' cannot spoof the caller", spoofed.principal === "bob", spoofed.principal);

  const a3 = await fabric.query(acctQ, { principal: "alice" });
  check("cache: alice's repeated query is a hit", a3.provenance[0]?.cacheHit === true, a3.provenance[0]);
  fabric.flushCache("alice");
  const a4 = await fabric.query(acctQ, { principal: "alice" });
  check("cache: flushing a principal forces a re-fetch", a4.provenance[0]?.cacheHit === false, a4.provenance[0]);

  // --- Audit log ---
  const audit = fabric.auditLog(100);
  check("audit log has entries", audit.length > 0, audit.length);
  check("audit entries carry a principal", audit.every((e) => typeof e.principal === "string"), audit[0]);

  // --- HubSpot + Stripe thin connectors ---
  const hs = await fabric.query("SELECT id, firstname, email FROM contact WHERE company = 'Acme'");
  check("hubspot: Acme contacts = 1", hs.rowCount === 1, hs.rows);
  check("hubspot: served from hubspot", hs.provenance[0]?.source === "hubspot", hs.provenance);
  const st = await fabric.query("SELECT id, amount_due, status FROM invoice WHERE status = 'paid'");
  check("stripe: paid invoices = 4", st.rowCount === 4, st.rows);
  check("stripe: served from stripe", st.provenance[0]?.source === "stripe", st.provenance);

  // --- Capture (reuse the live fabric; no second boot) ---
  const capWorkload = [
    { sql: "SELECT Id, Name FROM account WHERE Industry = 'Technology'", principal: "alice" },
    { sql: "SELECT Id, Name FROM account WHERE Industry = 'Technology'", principal: "alice" },
    { sql: "SELECT id, name FROM customer WHERE region = 'EMEA'", principal: "alice" },
    { sql: "SELECT Id, Name FROM account WHERE Industry = 'Technology'", principal: "bob" },
  ];
  const capEvents = await captureFromFabric(fabric, capWorkload, { scope: "alice" });
  check("capture: records >= 3 alice source-fetch events", capEvents.length >= 3, capEvents.length);
  check("capture: events carry source + principal + liveRows", capEvents.every((e) => typeof e.source === "string" && typeof e.principal === "string" && Array.isArray(e.liveRows)), capEvents[0]);
  check("capture: scope filter excluded bob", capEvents.every((e) => e.principal === "alice"), capEvents.map((e) => e.principal));
  const sfOnly = await captureFromFabric(fabric, capWorkload, { source: "salesforce" });
  check("capture: --source filter keeps only salesforce", sfOnly.length > 0 && sfOnly.every((e) => e.source === "salesforce"), sfOnly.map((e) => e.source));

  // --- Proxy mode (wrap vendor MCP servers) ---
  const proxyTools = fabric.proxyTools();
  check("proxy: lists salesforce + hubspot", proxyTools.some((p) => p.id === "salesforce") && proxyTools.some((p) => p.id === "hubspot"), proxyTools.map((p) => p.id));
  check("proxy: only read-only tools exposed", proxyTools.every((p) => p.readOnlyTools.every((t) => !/update|create|delete|write/i.test(t))), proxyTools);
  const p1 = await fabric.proxyCall("salesforce", "query_accounts", { industry: "Technology" }, "alice");
  check("proxy: query_accounts returns rows (miss)", p1.cacheHit === false && p1.apiCalls === 1, p1);
  const p2 = await fabric.proxyCall("salesforce", "query_accounts", { industry: "Technology" }, "alice");
  check("proxy: identical call is a cache hit", p2.cacheHit === true && p2.apiCalls === 0, p2);
  const p3 = await fabric.proxyCall("salesforce", "query_accounts", { industry: "Technology" }, "bob");
  check("proxy: different principal does NOT share cache", p3.cacheHit === false, p3);
  let writeRefused = false;
  try {
    await fabric.proxyCall("salesforce", "update_account", { id: "001A1", name: "X" }, "alice");
  } catch {
    writeRefused = true;
  }
  check("proxy: write tool refused", writeRefused);

  check("audit: hash chain verifies", fabric.auditVerify().ok === true, fabric.auditVerify());

  // --- Declarative connector: the same CRM, now driven by a JSON spec ---
  const decl = new DeclarativeConnector(loadDeclarativeSpec("crm"));
  const dres = await decl.query({
    source: "crm",
    resource: "customers",
    fields: ["id", "name", "region"],
    predicate: { kind: "cmp", field: "region", op: "=", value: "EMEA" },
  });
  check("declarative: spec-driven EMEA customers = 2", dres.rows.length === 2, dres.rows);

  const declHs = new DeclarativeConnector(loadDeclarativeSpec("hubspot"));
  const hsRows = await declHs.query({ source: "hubspot", resource: "contacts", fields: ["id", "firstname"] });
  check("declarative: hubspot spec returns 5 contacts", hsRows.rows.length === 5, hsRows.rows.length);

  const declSt = new DeclarativeConnector(loadDeclarativeSpec("stripe"));
  const stRows = await declSt.query({ source: "stripe", resource: "invoices", fields: ["id", "status"], predicate: { kind: "cmp", field: "status", op: "=", value: "paid" } });
  check("declarative: stripe spec returns 4 paid invoices", stRows.rows.length === 4, stRows.rows.length);

  const status = await fabric.status();
  check("status: live snapshot has health + freshness + quota", Array.isArray(status.health) && Array.isArray(status.freshness) && Array.isArray(status.cost.quota));

  const drift = await fabric.drift();
  check("drift: detects the stale customer email in the replica", drift.some((d) => d.entity === "customer" && d.divergences.some((x) => x.field === "email")));

  const alerts = await fabric.alerts();
  check("alerts: drift produces a critical alert", alerts.alerts.some((a) => a.type === "drift" && a.severity === "critical"), alerts.alerts);

  const savings = fabric.savingsReport();
  check("savings: per-source + dollars-avoided fields present", Array.isArray(savings.perSource) && typeof savings.dollarsAvoided === "number" && typeof savings.callsAvoided === "number", savings);

  const pricing = fabric.pricingReport();
  check("pricing: bill combines plan + savings", pricing.bill.dueUsd === 500 && typeof pricing.bill.dollarsAvoided === "number", pricing.bill);

  await fabric.shutdown();
}

function replayTests(): void {
  console.log("== Replay harness tests ==");
  const traffic = generateTraffic();
  const models = loadBilling();
  const scoped = simulate(traffic, models, { scope: "per-user" });
  check("replay: quota-weighted reduction >= 50%", scoped.weightedCallReduction >= 0.5, scoped.weightedCallReduction);
  check("replay: 0 answers past SLA", scoped.servedPastSla === 0, scoped.servedPastSla);
  check("replay: 0 breaches", scoped.breaches === 0, scoped.breaches);

  const naive = simulate(traffic, models, { scope: "per-user", ttlOverrideMs: Infinity });
  check("replay: naive no-expiry cache breaches > 0", naive.breaches > 0, naive.breaches);
}

function ingestTests(): void {
  console.log("== Ingest + billing tests ==");
  const anon1 = normalizeToCaptureEvent({ at: "2026-12-07T09:00:00Z", source: "crm", resource: "customers", fields: ["id"], rows: [{ id: 1 }] });
  const anon2 = normalizeToCaptureEvent({ at: "2026-12-07T09:01:00Z", source: "crm", resource: "customers", fields: ["id"], rows: [{ id: 1 }] });
  check(
    "ingest: missing principal -> unique anon principal (no sharing)",
    anon1.principal !== anon2.principal && anon1.principal.startsWith("__anon__"),
    [anon1.principal, anon2.principal]
  );
  check("ingest: rows present -> freshness scored", anon1.freshnessScored === true, anon1.freshnessScored);
  const noTruth = normalizeToCaptureEvent({ at: "2026-12-07T09:00:00Z", principal: "x", source: "crm", resource: "customers" });
  check("ingest: no rows/updatedAt -> freshness unscored", noTruth.freshnessScored === false, noTruth.freshnessScored);

  const gateway = ingestGatewayLogs('{"time":"2026-12-07T09:00:00Z","host":"api.hubspot.com","path":"/crm/v3/objects/contacts","responseBody":{"records":[{"id":"1"}]}}\n');
  check("ingest: gateway log maps host -> source", gateway[0]?.source === "hubspot" && gateway[0]?.freshnessScored === true, gateway[0]);

  const toolCall = ingestAgentToolCalls('{"timestamp":"2026-12-07T09:00:00Z","user_id":"alice","tool_name":"salesforce_query","tool_input":{"sql":"SELECT Id, Name FROM account LIMIT 5"},"tool_output":{"records":[{"Id":"1","LastModifiedDate":"2026-12-07T08:00:00Z"}]}}\n');
  check("ingest: agent tool-call infers source + resource", toolCall[0]?.source === "salesforce" && toolCall[0]?.resource === "account", toolCall[0]);
  check("ingest: agent tool-call extracts rows + freshness", toolCall[0]?.freshnessScored === true && toolCall[0]?.liveRows.length === 1, toolCall[0]);

  const models = loadBilling();
  check("billing: stripe is rate-limit + quotaScarce", models.some((m) => m.id === "stripe" && m.quotaScarce && m.billing === "rate-limit"), models.filter((m) => m.id === "stripe"));
  check("billing: hubspot is tier-cap", models.some((m) => m.id === "hubspot" && m.billing === "tier-cap"), models.filter((m) => m.id === "hubspot"));
}

function auditTamperTest(): void {
  console.log("== Audit tamper-evidence test ==");
  const path = resolve(process.cwd(), "data", "audit-test.jsonl");
  rmSync(path, { force: true });
  const log = new AuditLog(path);
  log.record({ at: new Date().toISOString(), principal: "a", action: "x", bytes: 1, apiCalls: 0, estimatedEgressCost: 0, cacheHits: 0, cacheMisses: 1 });
  log.record({ at: new Date().toISOString(), principal: "b", action: "y", bytes: 1, apiCalls: 0, estimatedEgressCost: 0, cacheHits: 0, cacheMisses: 1 });
  check("audit: fresh chain verifies", log.verify().ok === true, log.verify());
  const content = readFileSync(path, "utf8");
  writeFileSync(path, content.replace('"action":"x"', '"action":"z"'), "utf8");
  check("audit: tamper detected", log.verify().ok === false, log.verify());
  rmSync(path, { force: true });
}

function oauthTests(): void {
  console.log("== OAuth client tests ==");
  const client = new OAuthClient({
    clientId: "cid",
    clientSecret: "secret",
    authorizationUrl: "https://login.example.com/authorize",
    tokenUrl: "https://login.example.com/token",
    redirectUri: "https://app.example.com/cb",
    scopes: ["read"],
  });
  const url = new URL(client.authorizeUrl("state123"));
  check(
    "oauth: authorizeUrl carries code + scope + state",
    url.searchParams.get("response_type") === "code" &&
      url.searchParams.get("scope") === "read" &&
      url.searchParams.get("state") === "state123",
    url.toString()
  );
  const vault = new OAuthTokenVault(client, "salesforce");
  vault.store("alice", { accessToken: "tok-a", refreshToken: "r-a", expiresAt: Date.now() + 600_000 });
  check("oauth: resolves a live token", vault.resolveBearer("salesforce", "alice") === "tok-a", vault.resolveBearer("salesforce", "alice"));
  vault.store("bob", { accessToken: "tok-b", expiresAt: Date.now() - 1000 });
  check("oauth: expired token returns undefined", vault.resolveBearer("salesforce", "bob") === undefined, vault.resolveBearer("salesforce", "bob"));
}

function quotaTests(): void {
  console.log("== Quota enforcement tests ==");
  const daily = new QuotaManager();
  daily.setBudget("crm", { dailyLimit: 2, rateLimitPerSec: 1000 });
  check("quota: allows calls under budget", daily.acquire("crm", "alice").ok && daily.acquire("crm", "alice").ok);
  const refused = daily.acquire("crm", "alice");
  check("quota: refuses when daily budget exhausted", refused.ok === false && refused.reason === "daily quota exhausted", refused);

  const rate = new QuotaManager();
  rate.setBudget("stripe", { dailyLimit: 100, rateLimitPerSec: 1 });
  check("quota: first call passes the rate limit", rate.acquire("stripe", "bob").ok === true);
  const r2 = rate.acquire("stripe", "bob");
  check("quota: immediate second call is rate limited", r2.ok === false && r2.reason === "rate limited", r2);
  check("quota: rate limit is queueable (wait + retry)", r2.queueable === true, r2);
  check("quota: daily exhaustion is shed (not queueable)", refused.queueable === false, refused);

  const fair = new QuotaManager();
  fair.setBudget("hubspot", { dailyLimit: 100, rateLimitPerSec: 1000, fairUseThreshold: 0.5 });
  for (let i = 0; i < 9; i++) fair.acquire("hubspot", "alice");
  fair.acquire("hubspot", "bob");
  const hog = fair.report()[0].hog;
  check("quota: fair-use hog is detected", hog?.principal === "alice" && Math.round(hog.share * 10) === 9, hog);

  const prio = new QuotaManager();
  prio.setBudget("salesforce", { dailyLimit: 10, rateLimitPerSec: 1000, priorityPrincipals: new Set(["admin"]) });
  for (let i = 0; i < 9; i++) prio.acquire("salesforce", "alice");
  const blocked = prio.acquire("salesforce", "alice");
  check("quota: near-limit reserves the budget for priority callers", blocked.ok === false, blocked);
  const allowed = prio.acquire("salesforce", "admin");
  check("quota: priority principal is still allowed near the limit", allowed.ok === true, allowed);
}

function authTests(): void {
  console.log("== Auth (authenticated principals) tests ==");
  const resolver = createPrincipalResolver({ "tok-a": "alice", "tok-b": "bob" });
  check("auth: no token -> default/anonymous", resolver.resolve(undefined) === (process.env.LATTICE_PRINCIPAL ?? "anonymous"), resolver.resolve(undefined));
  check("auth: bearer token resolves to a principal", resolver.resolve("Bearer tok-a") === "alice", resolver.resolve("Bearer tok-a"));
  check("auth: unknown token is not trusted", resolver.resolve("Bearer evil-token").startsWith("token:"), resolver.resolve("Bearer evil-token"));
}

async function secretStoreTests(): Promise<void> {
  console.log("== Secret store (AKV) tests ==");
  const env = new EnvSecretStore();
  await env.put("LATTICE_TEST_SECRET", "x");
  check("secrets: env store round-trips", (await env.get("LATTICE_TEST_SECRET")) === "x");
  const http = new HttpSecretStore("https://example.vault.azure.net/");
  check("secrets: AKV URL is well-formed", http.url("lattice-salesforce") === "https://example.vault.azure.net/secrets/lattice-salesforce?api-version=7.4", http.url("lattice-salesforce"));
}

async function controlPlaneTests(): Promise<void> {
  console.log("== Control plane + Stripe (mock) tests ==");
  const stripe = new StripeClient({ secretKey: "mock_key", mock: true });
  const c = await stripe.createCustomer("Acme", "a@b.com");
  const price = await stripe.createPrice((await stripe.createProduct("Acme — Pilot")).id, 50000);
  const sub = await stripe.createSubscription(c.id, price.id);
  await stripe.reportUsage(sub.itemId, 8000);
  check("stripe: customer + subscription provisioned (mock)", c.id.includes("mock") && sub.id.includes("mock"), { c, sub });
  check("stripe: metered usage reported", stripe.reportedUsage.get(sub.itemId) === 8000, [...stripe.reportedUsage.entries()]);
  const share = computeBill({ id: "enterprise", name: "Enterprise", shareOfSavings: 0.3 }, { dollarsAvoided: 1200, callsAvoided: 200000 });
  check("control plane: share-of-savings bill = 30% of savings", share.dueUsd === 360, share);
  const flat = computeBill({ id: "pilot", name: "Pilot", monthlyUsd: 500 }, { dollarsAvoided: 12.5, callsAvoided: 8000 });
  check("control plane: flat pilot bill = $500", flat.dueUsd === 500, flat);
}

function rbacTests(): void {
  console.log("== RBAC tests ==");
  check("rbac: unknown principal defaults to viewer", roleOf("nobody") === "viewer", roleOf("nobody"));
  check("rbac: admin principal resolves to admin", roleOf("admin") === "admin", roleOf("admin"));
  check("rbac: admin clears the admin gate", can("admin", "admin") === true, can("admin", "admin"));
  check("rbac: viewer is denied the admin gate", can("viewer", "admin") === false, can("viewer", "admin"));
  check("rbac: operator clears operator but not admin", can("operator", "operator") === true && can("operator", "admin") === false, true);
}

function securityControlsTests(): void {
  console.log("== PII + residency tests ==");
  check("pii: email is masked", maskPii("hi alice@acme.com ok") === "hi [email] ok", maskPii("hi alice@acme.com ok"));
  check("pii: email field is sensitive", isSensitiveField("crm", "email") === true, isSensitiveField("crm", "email"));
  check("pii: non-sensitive field is not flagged", isSensitiveField("crm", "name") === false, isSensitiveField("crm", "name"));
  const r = residencyReport(["salesforce", "hubspot"]);
  check("residency: compliant sources produce no violations", r.violations.length === 0 && r.sources.length === 2, r);
}

function protocolTest(): Promise<void> {
  return new Promise((resolve) => {
    console.log("== MCP protocol test (stdio subprocess) ==");
    const child = spawn(process.execPath, ["dist/index.js"], {
      stdio: ["pipe", "pipe", "pipe"],
      cwd: process.cwd(),
    });

    let buf = "";
    let stderrText = "";
    let nextId = 0;
    const pending = new Map<number, (m: { result?: unknown; error?: unknown }) => void>();

    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg: { id?: number | string; result?: unknown; error?: unknown };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id !== undefined && pending.has(msg.id as number)) {
          pending.get(msg.id as number)!(msg);
          pending.delete(msg.id as number);
        }
      }
    });
    child.stderr.on("data", (d: Buffer) => {
      stderrText += d.toString();
    });

    const send = (method: string, params?: unknown): Promise<{ result?: unknown; error?: unknown }> => {
      const id = ++nextId;
      return new Promise((res) => {
        pending.set(id, res);
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      });
    };

    (async () => {
      try {
        const init = await send("initialize", {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "selftest", version: "0.0.0" },
        });
        check(
          "initialize returns tools capability",
          (init.result as { capabilities?: { tools?: unknown } })?.capabilities?.tools !== undefined,
          init
        );

        const list = await send("tools/list");
        const tools = (list.result as { tools?: unknown[] })?.tools;
        check("tools/list returns 10 tools", Array.isArray(tools) && tools.length === 10, tools?.length);

        const cat = await send("tools/call", { name: "catalog", arguments: {} });
        check(
          "catalog tool call returns text content",
          Array.isArray((cat.result as { content?: unknown[] })?.content) &&
            ((cat.result as { content: { type: string }[] }).content[0]?.type === "text"),
          cat
        );

        const q = await send("tools/call", {
          name: "query",
          arguments: {
            sql: "SELECT customer.name, order.amount FROM order JOIN customer ON order.customer_id = customer.id WHERE order.status = 'paid'",
          },
        });
        const text = (q.result as { content?: { type: string; text?: string }[] })?.content?.[0]?.text ?? "";
        const parsed = JSON.parse(text);
        check("query over MCP returns 6 rows", parsed.rowCount === 6, parsed.rowCount);

        const ping = await send("ping");
        check("ping responds", (ping.result as unknown) !== undefined, ping);
      } catch (e) {
        failures += 1;
        console.log(`  FAIL  protocol test -> ${e instanceof Error ? e.message : String(e)}`);
        if (stderrText.trim()) console.log(`        stderr: ${stderrText.trim()}`);
      } finally {
        child.stdin.end();
        setTimeout(() => {
          child.kill();
          resolve();
        }, 300);
      }
    })();
  });
}

(async () => {
  // Start each test run with a fresh audit log (previous runs predate hash-chaining).
  rmSync(resolve(process.cwd(), "data", "audit.jsonl"), { force: true });
  await engineTests();
  replayTests();
  ingestTests();
  auditTamperTest();
  oauthTests();
  quotaTests();
  authTests();
  await secretStoreTests();
  await controlPlaneTests();
  rbacTests();
  securityControlsTests();
  await protocolTest();
  console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})();
