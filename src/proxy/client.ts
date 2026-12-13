// Minimal MCP stdio *client*. Connects to a vendor MCP server process and speaks
// JSON-RPC over its stdin/stdout, so the gateway can wrap the vendor's tools with
// caching, quota counting, audit and read-only enforcement.

import { spawn, type ChildProcess } from "node:child_process";

export interface McpToolDef {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
  };
}

export interface McpToolResult {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

export class McpClient {
  private readonly child: ChildProcess;
  private nextId = 0;
  private readonly pending = new Map<number, (msg: { result?: unknown; error?: unknown }) => void>();
  private buf = "";
  private stderr = "";

  constructor(command: string, args: string[], env?: Record<string, string>) {
    this.child = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...env },
    });
    this.child.stdout!.on("data", (d: Buffer) => this.onData(d.toString()));
    this.child.stderr!.on("data", (d: Buffer) => {
      this.stderr += d.toString();
    });
  }

  private onData(chunk: string): void {
    this.buf += chunk;
    let i: number;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let msg: { id?: number; result?: unknown; error?: unknown };
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        this.pending.get(msg.id)!(msg);
        this.pending.delete(msg.id);
      }
    }
  }

  private send(method: string, params?: unknown): Promise<{ result?: unknown; error?: unknown }> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, resolve);
      this.child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`MCP '${method}' timed out; stderr: ${this.stderr.slice(-300)}`));
        }
      }, 10000);
    });
  }

  async initialize(): Promise<void> {
    const r = await this.send("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "lattice-proxy", version: "0.1.0" },
    });
    if (r.error) throw new Error(`initialize error: ${JSON.stringify(r.error)}`);
  }

  async listTools(): Promise<McpToolDef[]> {
    const r = await this.send("tools/list", {});
    if (r.error) throw new Error(`tools/list error: ${JSON.stringify(r.error)}`);
    return ((r.result as { tools?: McpToolDef[] })?.tools ?? []) as McpToolDef[];
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    const r = await this.send("tools/call", { name, arguments: args });
    if (r.error) throw new Error(`tools/call '${name}' error: ${JSON.stringify(r.error)}`);
    return r.result as McpToolResult;
  }

  close(): void {
    this.child.kill();
  }
}
