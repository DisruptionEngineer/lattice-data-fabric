// Proxy gateway: wraps vendor MCP servers so the gateway's cost + trust layer
// (permission-scoped cache, quota counting, audit, read-only enforcement) applies
// to their tool calls. Adding a vendor becomes a config entry, not a connector.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { McpClient, type McpToolDef } from "./client.js";
import type { AuditLog } from "../audit.js";
import type { Observability } from "../observability.js";
import type { QuotaManager } from "../quota.js";

export interface ProxyServerSpec {
  id: string;
  command: string;
  args: string[];
  freshnessSeconds: number;
  quotaProfile?: string;
}

function stableArgs(args: Record<string, unknown>): string {
  return JSON.stringify(args, Object.keys(args).sort());
}

export function loadProxyServers(path?: string): ProxyServerSpec[] {
  const file =
    path ??
    process.env.LATTICE_MCP_SERVERS ??
    resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "mcp-servers.json");
  if (!existsSync(file)) return [];
  const raw = JSON.parse(readFileSync(file, "utf8")) as { servers?: ProxyServerSpec[] };
  return raw.servers ?? [];
}

interface CacheEntry {
  value: unknown;
  storedAt: number;
}

export class ProxyGateway {
  private readonly clients = new Map<string, McpClient>();
  private readonly readTools = new Map<string, McpToolDef[]>();
  private readonly cache = new Map<string, CacheEntry>();
  private readonly calls = new Map<string, number>();

  constructor(
    private readonly servers: ProxyServerSpec[],
    private readonly audit: AuditLog,
    private readonly observability: Observability,
    private readonly quota: QuotaManager
  ) {}

  async start(): Promise<void> {
    for (const s of this.servers) {
      try {
        const client = new McpClient(s.command, s.args);
        await client.initialize();
        const tools = await client.listTools();
        const readOnly = tools.filter(
          (t) => !t.annotations || (t.annotations.readOnlyHint !== false && !t.annotations.destructiveHint)
        );
        this.clients.set(s.id, client);
        this.readTools.set(s.id, readOnly);
        this.calls.set(s.id, 0);
      } catch (e) {
        process.stderr.write(`[proxy] failed to start '${s.id}': ${e instanceof Error ? e.message : String(e)}\n`);
        this.readTools.set(s.id, []);
      }
    }
  }

  listServers(): Array<{ id: string; freshnessSeconds: number; readOnlyTools: string[] }> {
    return this.servers.map((s) => ({
      id: s.id,
      freshnessSeconds: s.freshnessSeconds,
      readOnlyTools: (this.readTools.get(s.id) ?? []).map((t) => t.name),
    }));
  }

  async call(
    serverId: string,
    tool: string,
    args: Record<string, unknown>,
    principal: string
  ): Promise<{ result: unknown; cacheHit: boolean; apiCalls: number }> {
    const spec = this.servers.find((s) => s.id === serverId);
    if (!spec) throw new Error(`unknown proxy server '${serverId}'`);
    const tools = this.readTools.get(serverId) ?? [];
    const toolDef = tools.find((t) => t.name === tool);
    if (!toolDef) {
      throw new Error(`tool '${tool}' on '${serverId}' is not available (write tools are refused in proxy mode)`);
    }
    const client = this.clients.get(serverId);
    if (!client) throw new Error(`proxy server '${serverId}' is not running`);

    const key = JSON.stringify({ server: serverId, tool, args: stableArgs(args), principal });
    const ttl = spec.freshnessSeconds * 1000;
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.storedAt <= ttl) {
      this.audit.record({
        at: new Date().toISOString(),
        principal,
        action: "proxy",
        sql: `${serverId}.${tool}`,
        sources: [serverId],
        bytes: 0,
        apiCalls: 0,
        estimatedEgressCost: 0,
        cacheHits: 1,
        cacheMisses: 0,
      });
      return { result: cached.value, cacheHit: true, apiCalls: 0 };
    }

    const quotaDecision = this.quota.acquire(serverId, principal);
    if (!quotaDecision.ok) {
      throw new Error(`quota refused for '${serverId}': ${quotaDecision.reason}`);
    }

    const r = await client.callTool(tool, args);
    const text = (r.content ?? []).map((c) => c.text ?? "").join("\n");
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = text;
    }

    this.calls.set(serverId, (this.calls.get(serverId) ?? 0) + 1);
    const bytes = Buffer.byteLength(text, "utf8");
    this.audit.record({
      at: new Date().toISOString(),
      principal,
      action: "proxy",
      sql: `${serverId}.${tool}`,
      sources: [serverId],
      bytes,
      apiCalls: 1,
      estimatedEgressCost: 0,
      cacheHits: 0,
      cacheMisses: 1,
    });
    this.observability.recordFetch({
      source: serverId,
      entity: tool,
      resource: tool,
      fields: [],
      bytes,
      apiCalls: 1,
      cacheHit: false,
      principal,
    });
    this.cache.set(key, { value, storedAt: Date.now() });
    return { result: value, cacheHit: false, apiCalls: 1 };
  }

  callsMade(serverId: string): number {
    return this.calls.get(serverId) ?? 0;
  }

  shutdown(): void {
    for (const c of this.clients.values()) c.close();
  }
}
