// In-process mock CRM vendor: a real HTTP server that the REST connector talks
// to over the loopback socket. It understands the same pushdown primitives as a
// real vendor API (ids, idsField, where, fields, limit) and enforces the
// bearer token the connector injects from its secret reference.

import { createServer, type Server } from "node:http";
import type { Predicate } from "../engine/ast.js";
import { evalPredicate } from "../engine/ast.js";
import type { Row } from "../types.js";
import { customers } from "./data.js";

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": payload.length,
  });
  res.end(payload);
}

function projectRows(rows: Row[], fields: string[]): Row[] {
  const wanted = new Set(fields);
  return rows.map((r) => {
    const out: Row = {};
    for (const f of wanted) if (f in r) out[f] = r[f];
    return out;
  });
}

export interface MockVendor {
  url: string;
  close: () => Promise<void>;
}

export function startMockVendor(port: number): Promise<MockVendor> {
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

    // Auth (demo mode): accept any Bearer token, or none. A real vendor would
    // validate the token and enforce per-user visibility here.
    const auth = req.headers.authorization;
    if (auth && !auth.startsWith("Bearer ")) {
      json(res, 401, { error: "unauthorized" });
      return;
    }

    if (url.pathname === "/api/health") {
      json(res, 200, { ok: true, vendor: "Acme CRM (mock)", auth: auth ? "bearer" : "none" });
      return;
    }

    if (url.pathname === "/api/customers") {
      let rows = customers.map((r) => ({ ...r }));

      const idsField = url.searchParams.get("idsField") ?? "id";
      const ids = url.searchParams.get("ids");
      if (ids) {
        const set = new Set(ids.split(","));
        rows = rows.filter((r) => set.has(String(r[idsField])));
      }

      const where = url.searchParams.get("where");
      if (where) {
        const pred = JSON.parse(where) as Predicate;
        rows = rows.filter((r) => evalPredicate(pred, r));
      }

      const fields = url.searchParams.get("fields");
      if (fields) rows = projectRows(rows, fields.split(","));

      const limit = url.searchParams.get("limit");
      if (limit) rows = rows.slice(0, Number(limit));

      // Simulate SaaS round-trip latency.
      setTimeout(() => json(res, 200, rows), 20 + Math.random() * 40);
      return;
    }

    json(res, 404, { error: "not found", path: url.pathname });
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(() => r());
          }),
      });
    });
  });
}
