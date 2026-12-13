// Mock Salesforce vendor: an HTTP server speaking a minimal subset of the
// Salesforce REST + SOQL API (SELECT ... FROM <object> [WHERE Id IN (...)]
// [AND field = value] [LIMIT n]) with pagination fields and LastModifiedDate.
// Used to exercise SalesforceConnector end-to-end offline.

import { createServer, type Server } from "node:http";
import type { Row } from "../types.js";

const ACCOUNTS: Row[] = [
  { Id: "001A1", Name: "Acme Corp", Industry: "Technology", BillingCountry: "US", LastModifiedDate: "2026-12-01T00:00:00Z" },
  { Id: "001A2", Name: "Globex", Industry: "Manufacturing", BillingCountry: "DE", LastModifiedDate: "2026-12-02T00:00:00Z" },
  { Id: "001A3", Name: "Initech", Industry: "Technology", BillingCountry: "UK", LastModifiedDate: "2026-12-03T00:00:00Z" },
  { Id: "001A4", Name: "Hooli", Industry: "Media", BillingCountry: "US", LastModifiedDate: "2026-12-04T00:00:00Z" },
  { Id: "001A5", Name: "Umbrella", Industry: "Pharma", BillingCountry: "CH", LastModifiedDate: "2026-12-05T00:00:00Z" },
];

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": payload.length });
  res.end(payload);
}

interface Soql {
  object: string;
  fields: string[];
  whereIdIn?: string[];
  whereEq?: { field: string; value: string };
  limit?: number;
}

function parseSoql(q: string): Soql {
  const m = /^\s*SELECT\s+(.+?)\s+FROM\s+(\w+)/i.exec(q);
  if (!m) throw new Error("unsupported SOQL: " + q.slice(0, 80));
  const fields = m[1].split(",").map((s) => s.trim());
  const object = m[2];
  const out: Soql = { object, fields };

  const whereIdx = q.toUpperCase().indexOf(" WHERE ");
  const limitIdx = q.toUpperCase().indexOf(" LIMIT ");
  if (limitIdx >= 0) out.limit = Number(q.slice(limitIdx + 7).trim());

  if (whereIdx >= 0) {
    const whereEnd = limitIdx >= 0 ? limitIdx : q.length;
    const where = q.slice(whereIdx + 7, whereEnd).trim();
    for (const part of where.split(/\s+AND\s+/i)) {
      const idIn = /^Id\s+IN\s*\((.*)\)$/i.exec(part.trim());
      if (idIn) {
        out.whereIdIn = idIn[1].split(",").map((s) => s.trim().replace(/^'|'$/g, ""));
        continue;
      }
      const eq = /^(\w+)\s*=\s*(.+)$/i.exec(part.trim());
      if (eq) {
        out.whereEq = { field: eq[1], value: eq[2].trim().replace(/^'|'$/g, "") };
      }
    }
  }
  return out;
}

function projectFields(rows: Row[], fields: string[]): Row[] {
  if (fields[0] === "*") return rows.map((r) => ({ ...r }));
  const wanted = new Set(fields);
  return rows.map((r) => {
    const o: Row = {};
    for (const f of wanted) if (f in r) o[f] = r[f];
    return o;
  });
}

export interface MockSalesforce {
  url: string;
  close: () => Promise<void>;
}

export function startMockSalesforce(port: number): Promise<MockSalesforce> {
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

    if (url.pathname === "/services/data/v60.0") {
      json(res, 200, { label: "Mock Salesforce (v60.0)", apiVersion: "v60.0" });
      return;
    }

    if (url.pathname === "/services/data/v60.0/query") {
      const q = url.searchParams.get("q") ?? "";
      let rows: Row[] = [];
      try {
        const soql = parseSoql(q);
        if (soql.object !== "Account") {
          json(res, 400, [{ message: "unsupported object", errorCode: "INVALID_TYPE" }]);
          return;
        }
        rows = ACCOUNTS.map((a) => ({ ...a }));
        if (soql.whereIdIn) {
          const set = new Set(soql.whereIdIn);
          rows = rows.filter((a) => set.has(String(a.Id)));
        }
        if (soql.whereEq) {
          rows = rows.filter((a) => String(a[soql.whereEq!.field]) === soql.whereEq!.value);
        }
        if (soql.limit) rows = rows.slice(0, soql.limit);
        rows = projectFields(rows, soql.fields);
      } catch (e) {
        json(res, 400, [{ message: String(e), errorCode: "MALFORMED_QUERY" }]);
        return;
      }

      setTimeout(() => {
        json(res, 200, { totalSize: rows.length, done: true, records: rows, nextRecordsUrl: null });
      }, 15 + Math.random() * 25);
      return;
    }

    json(res, 404, [{ message: "not found", errorCode: "NOT_FOUND" }]);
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
