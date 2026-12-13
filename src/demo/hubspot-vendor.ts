// Mock HubSpot vendor: minimal `/crm/v3/objects/{object}` list endpoint with
// properties projection. Exercises HubspotConnector offline.

import { createServer, type Server } from "node:http";
import type { Row } from "../types.js";

const CONTACTS: Row[] = [
  { id: "1001", firstname: "Alice", lastname: "Johnson", email: "alice@acme.com", company: "Acme", updatedAt: "2026-12-01T00:00:00Z" },
  { id: "1002", firstname: "Bob", lastname: "Smith", email: "bob@globex.com", company: "Globex", updatedAt: "2026-12-02T00:00:00Z" },
  { id: "1003", firstname: "Carol", lastname: "Wu", email: "carol@initech.com", company: "Initech", updatedAt: "2026-12-03T00:00:00Z" },
  { id: "1004", firstname: "Dan", lastname: "Lee", email: "dan@hooli.com", company: "Hooli", updatedAt: "2026-12-04T00:00:00Z" },
  { id: "1005", firstname: "Erin", lastname: "Patel", email: "erin@umbrella.com", company: "Umbrella", updatedAt: "2026-12-05T00:00:00Z" },
];

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": payload.length });
  res.end(payload);
}

function projectFields(rows: Row[], properties?: string): Row[] {
  if (!properties) return rows.map((r) => ({ ...r }));
  const wanted = new Set(properties.split(","));
  return rows.map((r) => {
    const o: Row = {};
    for (const f of wanted) if (f in r) o[f] = r[f];
    return o;
  });
}

export interface MockHubspot {
  url: string;
  close: () => Promise<void>;
}

export function startMockHubspot(port: number): Promise<MockHubspot> {
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const m = /^\/crm\/v3\/objects\/(\w+)$/.exec(url.pathname);
    if (m) {
      let rows = CONTACTS.filter((_) => m[1] === "contacts");
      if (m[1] !== "contacts") {
        json(res, 404, { status: "error", message: `unknown object ${m[1]}` });
        return;
      }
      rows = projectFields(rows, url.searchParams.get("properties") ?? undefined);
      const limit = Number(url.searchParams.get("limit") ?? "100");
      rows = rows.slice(0, limit);
      setTimeout(() => json(res, 200, { results: rows, paging: { next: null } }), 10 + Math.random() * 20);
      return;
    }
    json(res, 404, { status: "error", message: "not found" });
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
