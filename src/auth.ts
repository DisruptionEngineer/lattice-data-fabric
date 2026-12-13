// Authenticated principals: derive the caller identity from the transport (a
// bearer token in the Authorization header), never from a tool argument. This is
// the security prerequisite that moves the gateway from "demo-trustworthy" to
// "pilot-trustworthy".

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface PrincipalResolver {
  resolve(authorization: string | undefined): string;
}

/** Load a token -> principal map from config/principals.json (demo token store). */
export function loadPrincipalMap(path?: string): Record<string, string> {
  const file =
    path ??
    process.env.LATTICE_PRINCIPALS ??
    resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "principals.json");
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

export function createPrincipalResolver(map?: Record<string, string>): PrincipalResolver {
  const entries = map ?? loadPrincipalMap();
  return {
    resolve(authorization) {
      if (!authorization) return process.env.LATTICE_PRINCIPAL ?? "anonymous";
      const token = authorization.replace(/^Bearer\s+/i, "").trim();
      if (!token) return process.env.LATTICE_PRINCIPAL ?? "anonymous";
      return entries[token] ?? `token:${token.slice(0, 8)}`;
    },
  };
}
