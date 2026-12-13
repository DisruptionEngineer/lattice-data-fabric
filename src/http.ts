// Streamable-HTTP MCP transport: the same fabric served over POST /mcp so it can
// be hosted as a service (Docker, any cloud), not just spawned over stdio.

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Fabric } from "./fabric.js";
import { buildTools } from "./mcp/tools.js";
import { createDispatcher } from "./mcp/dispatch.js";
import type { RpcMessage } from "./mcp/protocol.js";
import { createPrincipalResolver } from "./auth.js";

const PORT = Number(process.env.PORT ?? 8080);

async function main(): Promise<void> {
  const fabric = await Fabric.start();

  let landing = "<!doctype html><title>Lattice</title><h1>Lattice</h1>";
  try {
    landing = readFileSync(
      resolve(process.env.LATTICE_HOME ?? process.cwd(), "docs", "index.html"),
      "utf8"
    );
  } catch {
    // minimal fallback; docs/ not present
  }

  const dispatch = createDispatcher({
    name: "lattice-data-fabric",
    version: "0.1.0",
    tools: buildTools(fabric),
    onShutdown: () => fabric.shutdown(),
  });
  const resolver = createPrincipalResolver();

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(landing);
      return;
    }

    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, name: "lattice-data-fabric" }));
      return;
    }

    if (req.method === "POST" && url.pathname === "/mcp") {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString()));
      req.on("end", async () => {
        let msg: RpcMessage;
        try {
          msg = JSON.parse(body) as RpcMessage;
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }));
          return;
        }
        try {
          const principal = resolver.resolve(req.headers.authorization);
          const responses = await dispatch(msg, principal);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(responses.length ? responses.map((r) => JSON.stringify(r)).join("\n") : "");
        } catch (e) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: String(e) } }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  server.listen(PORT, () => {
    process.stderr.write(`[lattice] streamable-http MCP listening on :${PORT}/mcp\n`);
  });
}

main().catch((e) => {
  process.stderr.write(`[lattice] fatal: ${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
  process.exit(1);
});
