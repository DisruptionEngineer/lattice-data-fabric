// Minimal MCP stdio transport: newline-delimited JSON-RPC 2.0 over stdin/stdout.
// This is the wire protocol used by MCP clients (DSH, Claude Desktop, the MCP
// Inspector, etc.). Implemented directly so the server has zero runtime deps.

export interface RpcCall {
  jsonrpc: "2.0";
  id: number | string;
  method: string;
  params?: unknown;
}

export interface RpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: unknown;
}

export type RpcMessage = RpcCall | RpcNotification;

export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

export const JSONRPC = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export function write(message: unknown): void {
  process.stdout.write(JSON.stringify(message) + "\n");
}

export function respond(id: number | string, result: unknown): void {
  write({ jsonrpc: "2.0", id, result });
}

export function respondError(id: number | string, error: RpcError): void {
  write({ jsonrpc: "2.0", id, error });
}

/**
 * Attach a handler to stdin. Calls `onMessage` for each complete JSON-RPC
 * message. Unknown/notification messages are passed through with no id.
 */
export function readMessages(onMessage: (msg: RpcMessage) => void): void {
  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk;
    let idx: number;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      try {
        onMessage(JSON.parse(line) as RpcMessage);
      } catch {
        // A malformed line cannot be attributed to a request id reliably; log and skip.
        process.stderr.write(`[lattice] dropped non-JSON stdin line: ${line.slice(0, 200)}\n`);
      }
    }
  });
}
