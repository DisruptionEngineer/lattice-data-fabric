// Mock HubSpot MCP server (stdio). One read-only tool, one write tool.

import { JSONRPC, readMessages, respond, respondError } from "../mcp/protocol.js";
import type { RpcCall } from "../mcp/protocol.js";

const CONTACTS = [
  { id: "1001", firstname: "Alice", lastname: "Johnson", email: "alice@acme.com" },
  { id: "1002", firstname: "Bob", lastname: "Smith", email: "bob@globex.com" },
  { id: "1003", firstname: "Carol", lastname: "Wu", email: "carol@initech.com" },
];

const TOOLS = [
  {
    name: "get_contact",
    description: "Get a contact by id (read-only).",
    inputSchema: { type: "object", properties: { id: { type: "string" }, principal: { type: "string" } } },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "create_contact",
    description: "Create a contact (write).",
    inputSchema: { type: "object", properties: { email: { type: "string" }, firstname: { type: "string" } } },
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
        serverInfo: { name: "hubspot-mock-mcp", version: "0.1.0" },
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
      if (tool.name === "create_contact") {
        respond(id, { content: [{ type: "text", text: JSON.stringify({ created: true, args: p?.arguments ?? {} }) }] });
        return;
      }
      const cid = p?.arguments?.id;
      const principal = p?.arguments?.principal ?? "anonymous";
      const rows = CONTACTS.filter((c) => !cid || c.id === String(cid));
      respond(id, { content: [{ type: "text", text: JSON.stringify({ principal, count: rows.length, rows }) }] });
      return;
    }
    default:
      respondError(id, { code: JSONRPC.METHOD_NOT_FOUND, message: `method not found: ${msg.method}` });
  }
});
