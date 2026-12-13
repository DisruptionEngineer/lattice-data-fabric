// Per-principal token vault: resolves a SaaS OAuth bearer token for a given
// (source, principal). This is the per-user OAuth passthrough primitive — the
// gateway holds each user's token and injects it per query, so one user's
// cached answer can never be served under another user's credentials.
//
// The authorization-code handshake / refresh is a runtime concern left to a
// production OAuth client; here we resolve tokens from a local vault file
// (config/tokens.json) with environment-variable fallbacks.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface TokenVault {
  resolveBearer(source: string, principal: string): string | undefined;
}

interface TokenFile {
  [principal: string]: { [source: string]: string };
}

function defaultPath(): string {
  const home = process.env.LATTICE_HOME ?? process.cwd();
  return resolve(home, "config", "tokens.json");
}

export class FileTokenVault implements TokenVault {
  private readonly path: string;
  private cache: TokenFile | null = null;

  constructor(path?: string) {
    this.path = path ?? process.env.LATTICE_TOKENS ?? defaultPath();
  }

  private load(): TokenFile {
    if (this.cache) return this.cache;
    if (existsSync(this.path)) {
      try {
        this.cache = JSON.parse(readFileSync(this.path, "utf8")) as TokenFile;
      } catch {
        this.cache = {};
      }
    } else {
      this.cache = {};
    }
    return this.cache;
  }

  resolveBearer(source: string, principal: string): string | undefined {
    const file = this.load();

    // 1. Per-principal, per-source token from the vault file.
    const perPrincipal = file[principal]?.[source];
    if (perPrincipal) return perPrincipal;

    // 2. Per-principal, per-source token from the environment.
    const envKey = `LATTICE_${source.toUpperCase()}_${principal.toUpperCase()}_TOKEN`;
    if (process.env[envKey]) return process.env[envKey];

    // 3. Shared fallback ("*" principal), then a source-wide env token.
    const shared = file["*"]?.[source];
    if (shared) return shared;
    const sharedEnv = `LATTICE_${source.toUpperCase()}_TOKEN`;
    if (process.env[sharedEnv]) return process.env[sharedEnv];

    return undefined;
  }
}
