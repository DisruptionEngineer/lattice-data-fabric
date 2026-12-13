// Append-only audit log with tamper-evidence. Every entry carries the SHA-256
// hash of the previous entry, so a deleted or edited line is detectable via
// `verify()`. Security is the #1 MCP adoption blocker, so the audit trail is part
// of the gateway's core, not a paid add-on.

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { maskPii } from "./pii.js";

export interface AuditEntry {
  at: string;
  principal: string;
  action: string;
  sql?: string;
  sources?: string[];
  bytes: number;
  apiCalls: number;
  estimatedEgressCost: number;
  cacheHits: number;
  cacheMisses: number;
  /** SHA-256 of the previous entry (chain link). */
  prevHash?: string;
  /** SHA-256 of this entry's content (including prevHash). */
  hash?: string;
  [key: string]: unknown;
}

function sha256(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

/** Stable serialization with sorted top-level keys. */
function canonical(e: Record<string, unknown>): string {
  return JSON.stringify(e, Object.keys(e).sort());
}

function defaultPath(): string {
  const home = process.env.LATTICE_HOME ?? process.cwd();
  return resolve(home, "data", "audit.jsonl");
}

export class AuditLog {
  private readonly path: string;
  private lastHashMemo: string | undefined;

  constructor(path?: string) {
    this.path = path ?? process.env.LATTICE_AUDIT_LOG ?? defaultPath();
  }

  private lastHash(): string {
    if (this.lastHashMemo === undefined) {
      this.lastHashMemo = "";
      if (existsSync(this.path)) {
        const lines = readFileSync(this.path, "utf8").split("\n").filter((l) => l.trim());
        if (lines.length > 0) {
          try {
            this.lastHashMemo = (JSON.parse(lines[lines.length - 1]) as AuditEntry).hash ?? "";
          } catch {
            this.lastHashMemo = "";
          }
        }
      }
    }
    return this.lastHashMemo;
  }

  record(entry: AuditEntry): void {
    const prevHash = this.lastHash();
    const rec: AuditEntry = {
      ...entry,
      // Redact PII-looking values from the stored query text.
      sql: entry.sql ? maskPii(entry.sql) : entry.sql,
      prevHash,
    };
    const hash = sha256(canonical(rec as Record<string, unknown>));
    const line = { ...rec, hash };
    appendFileSync(this.path, JSON.stringify(line) + "\n", "utf8");
    this.lastHashMemo = hash;
  }

  /** Return the most recent `limit` entries (chronological order). */
  read(limit = 200): AuditEntry[] {
    if (!existsSync(this.path)) return [];
    return readFileSync(this.path, "utf8")
      .split("\n")
      .filter((l) => l.trim())
      .slice(-limit)
      .map((l) => {
        try {
          return JSON.parse(l) as AuditEntry;
        } catch {
          return null;
        }
      })
      .filter((e): e is AuditEntry => e !== null);
  }

  /** Verify the hash chain; returns the first tampered line index, or null. */
  verify(): { ok: boolean; tamperedAt: number | null } {
    if (!existsSync(this.path)) return { ok: true, tamperedAt: null };
    const lines = readFileSync(this.path, "utf8").split("\n").filter((l) => l.trim());
    let prev = "";
    for (let i = 0; i < lines.length; i++) {
      let e: AuditEntry;
      try {
        e = JSON.parse(lines[i]) as AuditEntry;
      } catch {
        return { ok: false, tamperedAt: i };
      }
      const { hash, ...rest } = e;
      if ((e.prevHash ?? "") !== prev) return { ok: false, tamperedAt: i };
      if (hash !== sha256(canonical(rest as Record<string, unknown>))) {
        return { ok: false, tamperedAt: i };
      }
      prev = hash ?? "";
    }
    return { ok: true, tamperedAt: null };
  }

  pathname(): string {
    return this.path;
  }
}
