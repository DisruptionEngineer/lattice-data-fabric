// Mock Salesforce MCP server (stdio). Exposes one read-only tool and one write
// tool, so the gateway's read-only filtering can be exercised. Each read tool
// echoes the `principal` it was called with (the gateway injects it; real hosted
// MCP servers enforce per-user OAuth server-side).

import { JSONRPC, readMessages, respond, respondError } from "../mcp/protocol.js";
import type { RpcCall } from "../mcp/protocol.js";

const ACCOUNTS = [
  { Id: "001A1", Name: "Acme Corp", Industry: "Technology", BillingCountry: "US" },
  { Id: "001A2", Name: "Globex", Industry: "Manufacturing", BillingCountry: "DE" },
  { Id: "001A3", Name: "Initech", Industry: "Technology", BillingCountry: "UK" },
  { Id: "001A4", Name: "Hooli", Industry: "Media", BillingCountry: "US" },
];

const TOOLS = [
  {
    name: "query_accounts",
    description: "List accounts, optionally filtered by industry (read-only).",
    inputSchema: { type: "object", properties: { industry: { type: "string" }, principal: { type: "string" } } },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "update_account",
    description: "Update an account name (write).",
    inputSchema: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } } },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
];

readMessages((msg) => {
  const id = (msg as RpcCall).id;
  if (id === undefined) return;

  switch (msg.method) {
    case "initialize":
      respond(id, {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "salesforce-mock-mcp", version: "0.1.0" },
      });
      return;
    case "tools/list":
      respond(id, { tools: TOOLS });
      return;
    case "tools/call": {
      const p = msg.params as { name?: string; arguments?: Record<string, unknown> } | undefined;
      const tool = TOOLS.find((t) => t.name === p?.name);
      if (!tool) {
        respondError(id, { code: JSONRPC.INVALID_PARAMS, message: `unknown tool '${p?.name}'` });
        return;
      }
      if (tool.name === "update_account") {
        respond(id, { content: [{ type: "text", text: JSON.stringify({ written: true, args: p?.arguments ?? {} }) }] });
        return;
      }
      const industry = p?.arguments?.industry;
      const principal = p?.arguments?.principal ?? "anonymous";
      const rows = ACCOUNTS.filter((a) => !industry || a.Industry === industry);
      respond(id, { content: [{ type: "text", text: JSON.stringify({ principal, count: rows.length, rows }) }] });
      return;
    }
    default:
      respondError(id, { code: JSONRPC.METHOD_NOT_FOUND, message: `method not found: ${msg.method}` });
  }
});
