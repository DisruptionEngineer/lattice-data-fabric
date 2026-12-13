// Mock Stripe vendor: minimal `/v1/{resource}` list endpoint. Exercises
// StripeConnector offline.

import { createServer, type Server } from "node:http";
import type { Row } from "../types.js";

const INVOICES: Row[] = [
  { id: "in_1001", customer: "cus_A", amount_due: 1200, status: "paid", created: 1733011200 },
  { id: "in_1002", customer: "cus_A", amount_due: 45, status: "paid", created: 1733097600 },
  { id: "in_1003", customer: "cus_B", amount_due: 340, status: "open", created: 1733184000 },
  { id: "in_1004", customer: "cus_C", amount_due: 1200, status: "paid", created: 1733270400 },
  { id: "in_1005", customer: "cus_C", amount_due: 89, status: "paid", created: 1733356800 },
];

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": payload.length });
  res.end(payload);
}

export interface MockStripe {
  url: string;
  close: () => Promise<void>;
}

export function startMockStripe(port: number): Promise<MockStripe> {
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const m = /^\/v1\/(\w+)$/.exec(url.pathname);
    if (m) {
      if (m[1] !== "invoices") {
        json(res, 404, { error: { type: "invalid_request_error", message: `No such resource: ${m[1]}` } });
        return;
      }
      let rows = INVOICES.map((r) => ({ ...r }));
      const limit = Number(url.searchParams.get("limit") ?? "100");
      rows = rows.slice(0, limit);
      setTimeout(() => json(res, 200, { object: "list", data: rows, has_more: false }), 10 + Math.random() * 20);
      return;
    }
    json(res, 404, { error: { type: "invalid_request_error", message: "not found" } });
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
