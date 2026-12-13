// Transport-agnostic MCP dispatcher: turns an inbound JSON-RPC message into one
// or more outbound responses, shared by the stdio and HTTP transports.

import { JSONRPC } from "./protocol.js";
import type { RpcCall, RpcMessage } from "./protocol.js";
import type { ToolDef } from "./tools.js";

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export interface DispatcherOptions {
  name: string;
  version: string;
  tools: ToolDef[];
  onShutdown?: () => Promise<void> | void;
}

export type Dispatcher = (msg: RpcMessage, principal: string) => Promise<unknown[]>;

export function createDispatcher(opts: DispatcherOptions): Dispatcher {
  const toolsByName = new Map(opts.tools.map((t) => [t.name, t]));

  return async (msg, principal) => {
    const id = (msg as RpcCall).id;
    if (id === undefined) return []; // notification (e.g. notifications/initialized)

    const responses: unknown[] = [];
    const respond = (result: unknown) => responses.push({ jsonrpc: "2.0", id, result });
    const respondError = (error: { code: number; message: string; data?: unknown }) =>
      responses.push({ jsonrpc: "2.0", id, error });

    switch (msg.method) {
      case "initialize": {
        const requested = (msg.params as { protocolVersion?: string } | undefined)?.protocolVersion;
        const protocolVersion =
          requested && SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0];
        respond({
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: opts.name, version: opts.version },
          instructions:
            "Lattice zero-copy data fabric. Query federated vendor data in place; no copies, single source of truth.",
        });
        break;
      }

      case "ping":
        respond({});
        break;

      case "tools/list":
        respond({
          tools: opts.tools.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
          })),
        });
        break;

      case "tools/call": {
        const params = msg.params as { name?: string; arguments?: Record<string, unknown> } | undefined;
        const tool = toolsByName.get(params?.name ?? "");
        if (!tool) {
          respondError({
            code: JSONRPC.INVALID_PARAMS,
            message: `unknown tool '${params?.name ?? ""}'`,
          });
          break;
        }
        try {
          const result = await tool.handler(params?.arguments ?? {}, { principal });
          const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
          respond({ content: [{ type: "text", text }] });
        } catch (err) {
          const text = `ERROR: ${err instanceof Error ? err.message : String(err)}`;
          respond({ content: [{ type: "text", text }], isError: true });
        }
        break;
      }

      case "resources/list":
        respond({ resources: [] });
        break;

      case "prompts/list":
        respond({ prompts: [] });
        break;

      case "shutdown":
        respond({});
        void opts.onShutdown?.();
        break;

      default:
        respondError({ code: JSONRPC.METHOD_NOT_FOUND, message: `method not found: ${msg.method}` });
    }

    return responses;
  };
}
