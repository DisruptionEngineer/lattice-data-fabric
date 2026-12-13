// MCP server lifecycle over stdio JSON-RPC. Handles initialize, ping,
// tools/list, tools/call, and the empty resources/prompts lists that some
// clients request.

import { JSONRPC, readMessages, respond, respondError } from "./protocol.js";
import type { RpcCall } from "./protocol.js";
import type { ToolDef } from "./tools.js";

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export interface McpServerOptions {
  name: string;
  version: string;
  tools: ToolDef[];
  onShutdown?: () => Promise<void> | void;
}

export function startMcpServer(opts: McpServerOptions): void {
  const toolsByName = new Map(opts.tools.map((t) => [t.name, t]));

  readMessages((msg) => {
    const id = (msg as RpcCall).id;

    // Notifications have no id and expect no response.
    if (id === undefined) {
      return; // notifications/initialized, notifications/cancelled, etc.
    }

    switch (msg.method) {
      case "initialize": {
        const requested = (msg.params as { protocolVersion?: string } | undefined)?.protocolVersion;
        const protocolVersion =
          requested && SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0];
        respond(id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: opts.name, version: opts.version },
          instructions:
            "Lattice zero-copy data fabric. Query federated vendor data in place; no copies, single source of truth.",
        });
        return;
      }

      case "ping":
        respond(id, {});
        return;

      case "tools/list":
        respond(id, {
          tools: opts.tools.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
          })),
        });
        return;

      case "tools/call": {
        const params = msg.params as { name?: string; arguments?: Record<string, unknown> } | undefined;
        const tool = toolsByName.get(params?.name ?? "");
        if (!tool) {
          respondError(id, {
            code: JSONRPC.INVALID_PARAMS,
            message: `unknown tool '${params?.name ?? ""}'`,
          });
          return;
        }
        Promise.resolve()
          .then(() => tool.handler(params?.arguments ?? {}))
          .then((result) => {
            const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
            respond(id, { content: [{ type: "text", text }] });
          })
          .catch((err) => {
            const text = `ERROR: ${err instanceof Error ? err.message : String(err)}`;
            respond(id, { content: [{ type: "text", text }], isError: true });
          });
        return;
      }

      case "resources/list":
        respond(id, { resources: [] });
        return;

      case "prompts/list":
        respond(id, { prompts: [] });
        return;

      case "shutdown":
        respond(id, {});
        void opts.onShutdown?.();
        return;

      default:
        respondError(id, { code: JSONRPC.METHOD_NOT_FOUND, message: `method not found: ${msg.method}` });
    }
  });

  const shutdown = () => void opts.onShutdown?.();
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
