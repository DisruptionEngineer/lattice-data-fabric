// Fabric: the orchestrator that wires the catalog, connectors, federation
// engine, cache, and observability into one queryable system. This is the
// object the MCP tools expose.

import { Catalog } from "./catalog.js";
import { loadCatalog } from "./config.js";
import { CostAwareCache } from "./cache.js";
import { Observability } from "./observability.js";
import { AuditLog } from "./audit.js";
import { FileTokenVault } from "./tokens.js";
import type { Connector } from "./connectors/connector.js";
import { RestConnector } from "./connectors/rest.js";
import { RelationalConnector } from "./connectors/relational.js";
import { FileConnector } from "./connectors/file.js";
import { SalesforceConnector } from "./connectors/salesforce.js";
import { HubspotConnector } from "./connectors/hubspot.js";
import { StripeConnector } from "./connectors/stripe.js";
import { DeclarativeConnector, loadDeclarativeSpec } from "./connectors/declarative.js";
import { OAuthClient, OAuthTokenVault, loadOAuthProfiles, loadOAuthTokens, generateCodeVerifier, savePkce, loadPkce, type TokenRecord } from "./oauth.js";
import { ProxyGateway, loadProxyServers } from "./proxy/proxy.js";
import { QuotaManager } from "./quota.js";
import { loadBilling } from "./replay/billing.js";
import { loadPricing, computeBill } from "./pricing.js";
import { loadTenants, upsertTenant, type Tenant } from "./tenants.js";
import { createStripeClient } from "./billing/stripe.js";
import { residencyReport } from "./residency.js";
import { seedTables } from "./demo/data.js";
import { startMockVendor } from "./demo/vendor.js";
import { startMockSalesforce } from "./demo/salesforce-vendor.js";
import { startMockHubspot } from "./demo/hubspot-vendor.js";
import { startMockStripe } from "./demo/stripe-vendor.js";
import { parseSql } from "./engine/sql.js";
import { planQuery } from "./engine/plan.js";
import { execute, type ExecCtx } from "./engine/exec.js";
import type { CacheScope } from "./engine/cacheKey.js";
import type { CaptureEvent } from "./replay/types.js";
import type { CatalogSpec } from "./types.js";

export interface QueryOptions {
  /** Caller identity / permission scope. */
  principal?: string;
  /** "per-user" (default) keys the cache by principal; "shared" collapses it. */
  cacheScope?: CacheScope;
  /** False bypasses the cache (capture mode + the replay baseline). */
  cacheEnabled?: boolean;
  /** Optional capture sink: records each live fetch for offline replay. */
  capture?: (event: CaptureEvent) => void;
}

export class Fabric {
  readonly catalog: Catalog;
  readonly cache = new CostAwareCache();
  readonly observability = new Observability();
  readonly audit = new AuditLog();
  readonly tokens = new FileTokenVault();
  readonly quota = new QuotaManager();
  private readonly oauthVaults = new Map<string, OAuthTokenVault>();
  proxy!: ProxyGateway;

  private readonly connectors = new Map<string, Connector>();
  private readonly egressPerGiB = new Map<string, number>();
  private readonly cacheTtlMs: number;
  private readonly defaultPrincipal: string;
  private readonly vendors: Array<{ close: () => Promise<void> }> = [];

  private constructor(spec: CatalogSpec) {
    this.catalog = new Catalog(spec);
    this.cacheTtlMs = spec.fabric.defaultCacheTtlSeconds * 1000;
    this.defaultPrincipal = process.env.LATTICE_PRINCIPAL ?? "default";
    for (const s of spec.sources) {
      this.cache.setPolicy(s.id, {
        egressCostPerGiB: s.egressCostPerGiB,
        cacheEligible: s.cacheEligible,
        ttlMs: this.cacheTtlMs,
        maxCacheBytes: s.maxCacheBytes ?? 10 * 1024 * 1024,
        quotaScarce: s.quotaScarce ?? false,
      });
      this.observability.setEgress(s.id, s.egressCostPerGiB);
      this.egressPerGiB.set(s.id, s.egressCostPerGiB);
    }
  }

  static async start(configPath?: string): Promise<Fabric> {
    const spec = loadCatalog(configPath);
    const fabric = new Fabric(spec);

    // Boot the in-process mock vendor for any loopback source (demo only).
    const mockStarters: Record<string, (port: number) => Promise<{ close: () => Promise<void> }>> = {
      rest: startMockVendor,
      salesforce: startMockSalesforce,
      hubspot: startMockHubspot,
      stripe: startMockStripe,
    };
    for (const s of spec.sources) {
      const starter = mockStarters[s.type];
      if (starter && (s.endpoint?.includes("127.0.0.1") || s.endpoint?.includes("localhost"))) {
        const url = new URL(s.endpoint!);
        const port = url.port ? Number(url.port) : 18080;
        fabric.vendors.push(await starter(port));
      }
    }

    const tables = seedTables();
    for (const s of spec.sources) {
      let connector: Connector;
      switch (s.type) {
        case "rest":
          connector = new RestConnector(s, (source, principal) =>
            fabric.resolveToken(source, principal)
          );
          break;
        case "relational":
          connector = new RelationalConnector(s, tables);
          break;
        case "file":
          connector = new FileConnector(s);
          break;
        case "salesforce":
          connector = new SalesforceConnector(s, (source, principal) =>
            fabric.resolveToken(source, principal)
          );
          break;
        case "hubspot":
          connector = new HubspotConnector(s, (source, principal) =>
            fabric.resolveToken(source, principal)
          );
          break;
        case "stripe":
          connector = new StripeConnector(s, (source, principal) =>
            fabric.resolveToken(source, principal)
          );
          break;
        case "declarative":
          connector = new DeclarativeConnector(loadDeclarativeSpec(s.id), (source, principal) =>
            fabric.resolveToken(source, principal)
          );
          break;
      }
      fabric.connectors.set(s.id, connector);
    }
    for (const m of loadBilling()) {
      fabric.quota.setBudget(m.id, { dailyLimit: m.dailyLimit, rateLimitPerSec: m.rateLimitPerSec });
    }
    const profiles = loadOAuthProfiles();
    const storedTokens = loadOAuthTokens();
    for (const [source, profile] of Object.entries(profiles)) {
      const token = storedTokens[source];
      if (!token) continue;
      const client = new OAuthClient({
        clientId: profile.clientId,
        clientSecret: profile.clientSecret,
        authorizationUrl: profile.authorizationUrl,
        tokenUrl: profile.tokenUrl,
        redirectUri: profile.redirectUri,
        scopes: profile.scopes,
      });
      const vault = new OAuthTokenVault(client, source);
      vault.store("default", token);
      await vault.warm("default");
      fabric.oauthVaults.set(source, vault);
    }
    setInterval(() => {
      for (const vault of fabric.oauthVaults.values()) void vault.warm("default");
    }, 10 * 60 * 1000).unref();
    fabric.proxy = new ProxyGateway(loadProxyServers(), fabric.audit, fabric.observability, fabric.quota);
    await fabric.proxy.start();
    return fabric;
  }

  private execCtx(opts: QueryOptions = {}): ExecCtx {
    return {
      connectors: this.connectors,
      cache: this.cache,
      observability: this.observability,
      cacheTtlMs: this.cacheTtlMs,
      egressPerGiB: this.egressPerGiB,
      principal: opts.principal ?? this.defaultPrincipal,
      cacheScope: opts.cacheScope ?? "per-user",
      cacheEnabled: opts.cacheEnabled ?? true,
      capture: opts.capture,
      quota: this.quota,
    };
  }

  /** Run a unified federated query across all sources, zero-copy. */
  async query(sql: string, opts: QueryOptions = {}) {
    const principal = opts.principal ?? this.defaultPrincipal;
    const ast = parseSql(sql);
    const plan = planQuery(ast, this.catalog);
    const result = await execute(plan, this.execCtx(opts));

    this.audit.record({
      at: new Date().toISOString(),
      principal,
      action: "query",
      sql,
      sources: result.fetches.map((f) => f.source),
      bytes: result.totalBytes,
      apiCalls: result.totalApiCalls,
      estimatedEgressCost: result.estimatedEgressCost,
      cacheHits: result.fetches.filter((f) => f.cacheHit).length,
      cacheMisses: result.fetches.filter((f) => !f.cacheHit).length,
    });

    const provenance = result.fetches.map((f) => {
      const sot = this.catalog.sourceOfTruth(f.entity);
      return {
        entity: f.entity,
        qualifier: f.qualifier,
        source: f.source,
        resource: f.resource,
        sourceOfTruth: true,
        replicas: sot.replicas.map((r) => ({ source: r.source, resource: r.resource, role: r.role })),
        fields: f.fields,
        rowsFetched: f.rowsFetched,
        bytes: f.bytes,
        apiCalls: f.apiCalls,
        latencyMs: f.latencyMs,
        cacheHit: f.cacheHit,
        asOf: f.asOf,
      };
    });

    return {
      sql,
      principal,
      columns: result.columns,
      rows: result.rows,
      rowCount: result.rowCount,
      limitApplied: result.limitApplied,
      residualApplied: result.residualApplied,
      plan: {
        strategy: "zero-copy federated join (driver fetch + join-key pushdown + in-memory merge)",
        driver: plan.fetches[0]?.entity,
        steps: plan.fetches.map((f) => ({
          entity: f.entity,
          source: f.source,
          resource: f.resource,
          pushedPredicate: f.predicate ?? null,
          joinKeyPushdown: f.isDriver ? null : { idsField: f.idsField ?? null, idCount: f.ids?.length ?? 0 },
        })),
      },
      provenance,
      cost: {
        totalBytes: result.totalBytes,
        totalApiCalls: result.totalApiCalls,
        estimatedEgressCost: result.estimatedEgressCost,
      },
      cache: this.cache.stats(),
    };
  }

  catalogInfo(entity?: string) {
    const entities = entity
      ? [this.catalog.getEntity(entity)]
      : this.catalog.listEntities();
    return {
      fabric: this.catalog.spec.fabric,
      ownership: this.catalog.ownershipMap(),
      sources: this.catalog.listSources().map((s) => ({
        id: s.id,
        type: s.type,
        label: s.label,
        endpoint: s.endpoint ?? null,
        egressCostPerGiB: s.egressCostPerGiB,
        latencyMs: s.latencyMs,
        cacheEligible: s.cacheEligible,
      })),
      entities: entities.map((e) => ({
        name: e.name,
        sourceOfTruth: e.sourceOfTruth,
        resource: e.resource,
        primaryKey: e.primaryKey,
        fields: e.fields,
        freshnessSlaSeconds: e.freshnessSlaSeconds,
        replicas: e.replicas ?? [],
      })),
    };
  }

  sourceOfTruthInfo(entity: string) {
    const sot = this.catalog.sourceOfTruth(entity);
    return {
      entity,
      sourceOfTruth: { id: sot.source.id, label: sot.source.label, resource: sot.entitySpec.resource },
      primaryKey: sot.entitySpec.primaryKey,
      fields: sot.entitySpec.fields.map((f) => f.name),
      freshnessSlaSeconds: sot.entitySpec.freshnessSlaSeconds,
      replicas: sot.replicas.map((r) => ({
        source: r.source,
        resource: r.resource,
        role: r.role,
        note: r.note,
      })),
      guidance:
        sot.replicas.length === 0
          ? "No duplicate copies registered."
          : `Replica copies exist but are NOT source of truth; queries resolve to '${sot.source.id}' and ignore ${sot.replicas.map((r) => `${r.source}.${r.resource}`).join(", ")}.`,
    };
  }

  freshness(entity?: string) {
    const all = this.observability.snapshot(this.catalog.listEntities()).freshness;
    return entity ? all.filter((f) => f.entity === entity) : all;
  }

  lineage(entity?: string, field?: string) {
    const names = entity ? [entity] : this.catalog.listEntities().map((e) => e.name);
    return names.map((name) => {
      const sot = this.catalog.sourceOfTruth(name);
      const traces = this.observability
        .recentTraces(name)
        .slice(0, 10)
        .map((t) => ({
          at: new Date(t.at).toISOString(),
          source: t.source,
          resource: t.resource,
          fields: t.fields,
          bytes: t.bytes,
          cacheHit: t.cacheHit,
        }));
      return {
        entity: name,
        field: field ?? null,
        sourceOfTruth: sot.source.id,
        resource: sot.entitySpec.resource,
        replicaCopies: sot.replicas.map((r) => ({ source: r.source, resource: r.resource, role: r.role })),
        note: field ? `'${field}' is owned by '${sot.source.id}' (source of truth).` : undefined,
        recentTraces: traces,
      };
    });
  }

  costReport() {
    const snap = this.observability.snapshot(this.catalog.listEntities());
    return {
      totals: snap.totals,
      bySource: snap.bySource,
      cache: this.cache.stats(),
      quota: this.quota.report(),
    };
  }

  /** Measured savings: cache hits × per-call cost (USD avoided) for share-of-savings pricing. */
  savingsReport() {
    const models = loadBilling();
    const bySource = this.observability.snapshot(this.catalog.listEntities()).bySource;
    const perSource = bySource.map((s) => {
      const costPerCall = models.find((m) => m.id === s.source)?.costPerCall ?? 0;
      return {
        source: s.source,
        cacheHits: s.cacheHits,
        costPerCall,
        dollarsAvoided: s.cacheHits * costPerCall,
      };
    });
    const dollarsAvoided = perSource.reduce((a, s) => a + s.dollarsAvoided, 0);
    const callsAvoided = bySource.reduce((a, s) => a + s.cacheHits, 0);
    return { perSource, dollarsAvoided, callsAvoided };
  }

  /** Pricing + measured savings: the value delivered vs. the customer's bill. */
  pricingReport() {
    const pricing = loadPricing();
    const plan = pricing.plans.find((p) => p.id === pricing.activePlan) ?? pricing.plans[0];
    const savings = this.savingsReport();
    return { pricing, plan, savings, bill: computeBill(plan, savings) };
  }

  /** Control plane: tenants, their plans + usage + bills, and Stripe mode. */
  controlPlane() {
    const tenants = loadTenants();
    const pricing = loadPricing();
    const stripe = createStripeClient();
    const rows = tenants.map((t) => {
      const plan = pricing.plans.find((p) => p.id === t.plan) ?? pricing.plans[0];
      const usage = t.usage ?? { callsAvoided: 0, dollarsAvoided: 0, reportedAt: "" };
      return { tenant: t, plan, usage, bill: computeBill(plan, usage) };
    });
    return { tenants, rows, pricing, stripe: { mode: stripe.mock ? "mock" : "live" } };
  }

  /** Provision a tenant: Stripe customer + subscription (flat) or customer (share). */
  async provisionTenant(id: string, name: string, email: string, planId: string): Promise<Tenant> {
    const pricing = loadPricing();
    const plan = pricing.plans.find((p) => p.id === planId) ?? pricing.plans[0];
    const stripe = createStripeClient();
    const customer = await stripe.createCustomer(name, email);
    let subscriptionId: string | undefined;
    let itemId: string | undefined;
    if (plan.monthlyUsd) {
      const product = await stripe.createProduct(`${name} — ${plan.name}`);
      const price = await stripe.createPrice(product.id, Math.round(plan.monthlyUsd * 100), "month");
      const sub = await stripe.createSubscription(customer.id, price.id);
      subscriptionId = sub.id;
      itemId = sub.itemId;
    }
    const tenant: Tenant = {
      id,
      name,
      email,
      plan: plan.id,
      status: "active",
      stripeCustomerId: customer.id,
      stripeSubscriptionId: subscriptionId,
      stripeSubscriptionItemId: itemId,
      createdAt: new Date().toISOString(),
    };
    upsertTenant(tenant);
    return tenant;
  }

  /** Draft a one-off Stripe invoice for a tenant (flat pilot fee). */
  async invoiceTenant(id: string, amountUsd?: number): Promise<{ invoiceId: string; tenant: Tenant }> {
    const tenant = loadTenants().find((t) => t.id === id);
    if (!tenant) throw new Error(`no tenant '${id}'`);
    if (!tenant.stripeCustomerId) throw new Error(`tenant '${id}' has no Stripe customer — provision it first`);
    const pricing = loadPricing();
    const plan = pricing.plans.find((p) => p.id === tenant.plan) ?? pricing.plans[0];
    const amount = Math.round((amountUsd ?? plan.monthlyUsd ?? 0) * 100);
    const stripe = createStripeClient();
    const inv = await stripe.createInvoice(tenant.stripeCustomerId, amount, `${plan.name} — ${tenant.name}`);
    return { invoiceId: inv.id, tenant };
  }

  /** Record a tenant's usage and report metered usage to Stripe (share-of-savings). */
  async reportTenantUsage(id: string, callsAvoided: number, dollarsAvoided: number): Promise<Tenant> {
    const tenant = loadTenants().find((t) => t.id === id);
    if (!tenant) throw new Error(`no tenant '${id}'`);
    tenant.usage = { callsAvoided, dollarsAvoided, reportedAt: new Date().toISOString() };
    upsertTenant(tenant);
    if (tenant.stripeSubscriptionItemId) {
      await createStripeClient().reportUsage(tenant.stripeSubscriptionItemId, callsAvoided);
    }
    return tenant;
  }

  /** Rotate a source's OAuth token and record the rotation in the audit log. */
  async rotateToken(source: string): Promise<{ rotated: boolean }> {
    const vault = this.oauthVaults.get(source);
    const rotated = vault ? await vault.forceRefresh("default") : false;
    this.audit.record({
      at: new Date().toISOString(),
      principal: "system",
      action: "rotate-token",
      sources: [source],
      bytes: 0,
      apiCalls: 0,
      estimatedEgressCost: 0,
      cacheHits: 0,
      cacheMisses: 0,
    });
    return { rotated };
  }

  /** Build a vendor's OAuth authorization URL (stores the PKCE verifier). */
  authorizeUrl(source: string): string {
    const profile = loadOAuthProfiles()[source];
    if (!profile) throw new Error(`no oauth profile '${source}'`);
    const client = new OAuthClient({
      clientId: profile.clientId,
      clientSecret: profile.clientSecret,
      authorizationUrl: profile.authorizationUrl,
      tokenUrl: profile.tokenUrl,
      redirectUri: profile.redirectUri,
      scopes: profile.scopes,
    });
    const state = `${source}:${Date.now()}`;
    const verifier = generateCodeVerifier();
    savePkce(state, verifier);
    return client.authorizeUrl(state, verifier);
  }

  /** Exchange an authorization code and store the token in the OAuth vault. */
  async exchangeOAuthCode(source: string, code: string): Promise<TokenRecord> {
    const profile = loadOAuthProfiles()[source];
    if (!profile) throw new Error(`no oauth profile '${source}'`);
    const client = new OAuthClient({
      clientId: profile.clientId,
      clientSecret: profile.clientSecret,
      authorizationUrl: profile.authorizationUrl,
      tokenUrl: profile.tokenUrl,
      redirectUri: profile.redirectUri,
      scopes: profile.scopes,
    });
    const { verifier } = loadPkce();
    const token = await client.exchangeCode(code, verifier);
    const vault = this.oauthVaults.get(source) ?? new OAuthTokenVault(client, source);
    vault.store("default", token);
    this.oauthVaults.set(source, vault);
    return token;
  }

  auditLog(limit = 200) {
    return this.audit.read(limit);
  }

  auditVerify() {
    return this.audit.verify();
  }

  /** Evict a principal's (or a source's) cached entries — permission revocation. */
  flushCache(principal?: string, source?: string) {
    if (principal) return { flushed: this.cache.flushByPrincipal(principal) };
    if (source) return { flushed: this.cache.flushBySource(source) };
    return { flushed: 0 };
  }

  /** Resolve a source's bearer token: live OAuth vault first, then the file vault. */
  private resolveToken(source: string, principal: string): string | undefined {
    const vault = this.oauthVaults.get(source);
    if (vault) {
      const t = vault.resolveBearer(source, principal);
      if (t) return t;
    }
    return this.tokens.resolveBearer(source, principal);
  }

  /** Live observability snapshot: cost + quota + freshness + health + proxy + alerts. */
  async status() {
    return {
      fabric: this.catalog.spec.fabric,
      principal: this.defaultPrincipal,
      cost: this.costReport(),
      freshness: this.freshness(),
      health: await this.health(),
      proxy: this.proxyTools(),
      drift: await this.drift(),
      alerts: await this.alerts(),
      savings: this.savingsReport(),
      pricing: this.pricingReport(),
      residency: residencyReport(this.catalog.spec.sources.map((s) => s.id)),
    };
  }

  /** Live alerts: quota burn-rate, freshness breaches, and replica drift. */
  async alerts() {
    const now = new Date().toISOString();

    const quota = this.quota
      .report()
      .filter((q) => q.dailyLimit > 0)
      .map((q) => {
        const pct = q.used24h / q.dailyLimit;
        return {
          type: "quota",
          severity: pct >= 0.9 ? ("critical" as const) : pct >= 0.7 ? ("warning" as const) : ("ok" as const),
          source: q.source,
          message: `daily quota ${q.used24h}/${q.dailyLimit} used (${Math.round(pct * 100)}%)`,
          used24h: q.used24h,
          dailyLimit: q.dailyLimit,
          remaining: q.remaining,
          at: now,
        };
      })
      .filter((a) => a.severity !== "ok");

    const freshness = this.freshness()
      .filter((f) => f.status === "stale")
      .map((f) => ({
        type: "freshness",
        severity: "warning" as const,
        entity: f.entity,
        source: f.source,
        message: `entity '${f.entity}' is ${f.ageSeconds}s older than its ${f.freshnessSlaSeconds}s SLA`,
        ageSeconds: f.ageSeconds,
        at: now,
      }));

    const drift = (await this.drift())
      .filter((d) => d.divergences.length > 0)
      .map((d) => ({
        type: "drift",
        severity: "critical" as const,
        entity: d.entity,
        source: d.sourceOfTruth,
        replica: d.replica,
        message: `${d.divergences.length} divergence(s) between '${d.entity}' and its replica '${d.replica}'`,
        divergences: d.divergences,
        at: now,
      }));

    const fairUse = this.quota
      .report()
      .filter((q) => q.hog)
      .map((q) => ({
        type: "fair-use",
        severity: "warning" as const,
        source: q.source,
        message: `principal '${q.hog!.principal}' holds ${Math.round(q.hog!.share * 100)}% of '${q.source}' usage`,
        principal: q.hog!.principal,
        share: q.hog!.share,
        at: now,
      }));

    const alerts = [...quota, ...freshness, ...drift, ...fairUse];
    return { alerts, count: alerts.length };
  }

  /** Compare each entity's source of truth against its registered replicas. */
  async drift() {
    const out: Array<{
      entity: string;
      sourceOfTruth: string;
      replica: string;
      divergences: Array<{ key: string; field: string; sourceOfTruth: unknown; replica: unknown }>;
    }> = [];
    for (const e of this.catalog.listEntities()) {
      const sot = this.catalog.sourceOfTruth(e.name);
      if (sot.replicas.length === 0) continue;
      const sotConn = this.connectors.get(sot.source.id);
      if (!sotConn) continue;
      const sotRows = (
        await sotConn.query({ source: sot.source.id, resource: sot.entitySpec.resource, fields: ["*"] })
      ).rows;
      const pk = sot.entitySpec.primaryKey;
      for (const rep of sot.replicas) {
        const repConn = this.connectors.get(rep.source);
        if (!repConn) continue;
        const repRows = (await repConn.query({ source: rep.source, resource: rep.resource, fields: ["*"] })).rows;
        const divergences: Array<{ key: string; field: string; sourceOfTruth: unknown; replica: unknown }> = [];
        for (const sr of sotRows) {
          const rr = repRows.find((x) => String(x[pk]) === String(sr[pk]));
          if (!rr) {
            divergences.push({ key: String(sr[pk]), field: "(missing)", sourceOfTruth: sr[pk], replica: null });
            continue;
          }
          for (const f of Object.keys(sr)) {
            if (f === pk || !(f in rr)) continue; // only shared fields
            if (String(sr[f]) !== String(rr[f])) {
              divergences.push({ key: String(sr[pk]), field: f, sourceOfTruth: sr[f], replica: rr[f] });
            }
          }
        }
        out.push({
          entity: e.name,
          sourceOfTruth: sot.source.id,
          replica: `${rep.source}.${rep.resource}`,
          divergences,
        });
      }
    }
    return out;
  }

  proxyTools() {
    return this.proxy.listServers();
  }

  async proxyCall(server: string, tool: string, args: Record<string, unknown>, principal?: string) {
    return this.proxy.call(server, tool, args, principal ?? this.defaultPrincipal);
  }

  async health() {
    const out: Array<{ source: string; ok: boolean; latencyMs: number; detail?: string }> = [];
    for (const s of this.catalog.listSources()) {
      const c = this.connectors.get(s.id);
      const h = c ? await c.health() : { ok: false, latencyMs: 0, detail: "no connector" };
      out.push({ source: s.id, ok: h.ok, latencyMs: h.latencyMs, detail: h.detail });
    }
    return out;
  }

  async shutdown(): Promise<void> {
    this.proxy?.shutdown();
    await Promise.all(this.vendors.map((v) => v.close()));
  }
}
