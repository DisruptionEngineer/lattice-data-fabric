// MCP tool definitions. Each tool exposes one facet of the fabric: the catalog
// (source-of-truth registry), unified query, freshness, lineage, cost, health.

import type { Fabric } from "../fabric.js";
import { roleOf, can } from "../rbac.js";

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>, ctx: { principal: string }) => Promise<unknown> | unknown;
}

export function buildTools(fabric: Fabric): ToolDef[] {
  return [
    {
      name: "catalog",
      description:
        "List registered data sources and entities with their source of truth and any replica (duplicate copy) registrations.",
      inputSchema: {
        type: "object",
        properties: {
          entity: { type: "string", description: "Optional entity name to filter to." },
        },
      },
      handler: (args) => fabric.catalogInfo(args.entity as string | undefined),
    },
    {
      name: "source_of_truth",
      description:
        "Given an entity, return its single source of truth plus any known replica copies that must not be trusted.",
      inputSchema: {
        type: "object",
        properties: {
          entity: { type: "string", description: "Entity name (e.g. customer, order, product)." },
        },
        required: ["entity"],
      },
      handler: (args) => fabric.sourceOfTruthInfo(String(args.entity)),
    },
    {
      name: "query",
      description:
        "Run a unified SQL query across all data sources with zero-copy semantics. Supports SELECT, FROM, JOIN (INNER/LEFT), WHERE, and LIMIT. Entities are resolved to their source of truth automatically; columns are labeled entity.field with provenance.",
      inputSchema: {
        type: "object",
        properties: {
          sql: {
            type: "string",
            description:
              "Unified SQL, e.g. 'SELECT customer.name, order.amount FROM order JOIN customer ON order.customer_id = customer.id WHERE order.status = 'paid''.",
          },
        },
        required: ["sql"],
      },
      handler: (args, ctx) => fabric.query(String(args.sql), { principal: ctx.principal }),
    },
    {
      name: "freshness",
      description: "Report freshness/staleness of each entity against its SLA.",
      inputSchema: {
        type: "object",
        properties: {
          entity: { type: "string", description: "Optional entity name to filter to." },
        },
      },
      handler: (args) => fabric.freshness(args.entity as string | undefined),
    },
    {
      name: "lineage",
      description: "Show provenance for an entity or field: its source of truth, replica copies, and recent query traces.",
      inputSchema: {
        type: "object",
        properties: {
          entity: { type: "string", description: "Optional entity name." },
          field: { type: "string", description: "Optional field name." },
        },
      },
      handler: (args) =>
        fabric.lineage(args.entity as string | undefined, args.field as string | undefined),
    },
    {
      name: "cost_report",
      description:
        "Cost telemetry: bytes moved, vendor API calls, estimated egress cost, and cache hit rate / savings.",
      inputSchema: { type: "object", properties: {} },
      handler: () => fabric.costReport(),
    },
    {
      name: "health",
      description: "Check reachability and latency of each registered source.",
      inputSchema: { type: "object", properties: {} },
      handler: () => fabric.health(),
    },
    {
      name: "audit_log",
      description:
        "Return recent audit-log entries (who queried what, when, at what cost), optionally filtered to one principal, plus a tamper-evidence verification result.",
      inputSchema: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Max entries to return (default 200)." },
          principal: { type: "string", description: "Return only this principal's entries." },
        },
      },
      handler: (args, ctx) => {
        const limit = typeof args.limit === "number" ? (args.limit as number) : 200;
        const role = roleOf(ctx.principal);
        // Admins see every principal's entries; everyone else sees their own only.
        const entries = can(role, "admin")
          ? fabric.auditLog(limit)
          : fabric.auditLog(limit).filter((e) => e.principal === ctx.principal);
        return { entries, verified: fabric.auditVerify(), role };
      },
    },
    {
      name: "proxy_tools",
      description:
        "List vendor MCP servers wrapped by the gateway and their read-only tools (write tools are refused).",
      inputSchema: { type: "object", properties: {} },
      handler: () => fabric.proxyTools(),
    },
    {
      name: "proxy_call",
      description:
        "Call a read-only tool on a wrapped vendor MCP server, with the permission-scoped cache, quota counting and audit applied. Write tools are refused.",
      inputSchema: {
        type: "object",
        properties: {
          server: { type: "string", description: "Vendor server id (see proxy_tools)." },
          tool: { type: "string", description: "Read-only tool name on that server." },
          arguments: { type: "object", description: "Tool arguments." },
        },
        required: ["server", "tool"],
      },
      handler: (args, ctx) =>
        fabric.proxyCall(
          String(args.server),
          String(args.tool),
          (args.arguments as Record<string, unknown>) ?? {},
          ctx.principal
        ),
    },
  ];
}
