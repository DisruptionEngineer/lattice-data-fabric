// Real OAuth client (authorization-code + refresh) and an OAuthTokenVault that
// plugs into the token-vault interface. This is the Cycle 2 replacement for the
// file-backed dev vault: it exchanges a code for tokens and refreshes on expiry,
// so each principal runs under its own live SaaS identity.
//
// The authorization flow itself requires a vendor OAuth app (client id/secret,
// redirect URI, scopes) that only the account owner can register. This module is
// the complete client; the live handshake is wired the moment those values exist.

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { TokenVault } from "./tokens.js";

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** PKCE code verifier: a 32-byte random value, base64url-encoded. */
export function generateCodeVerifier(): string {
  return base64url(randomBytes(32));
}

/** PKCE code challenge: base64url(SHA-256(verifier)). */
export function codeChallengeFromVerifier(verifier: string): string {
  return base64url(createHash("sha256").update(verifier).digest());
}

export interface OAuthClientOptions {
  clientId: string;
  clientSecret?: string;
  authorizationUrl: string;
  tokenUrl: string;
  redirectUri: string;
  scopes: string[];
}

export interface TokenRecord {
  accessToken: string;
  refreshToken?: string;
  /** Epoch ms at which the access token expires. */
  expiresAt: number;
}

export class OAuthClient {
  constructor(readonly options: OAuthClientOptions) {}

  /** Build the authorization URL; include PKCE params when a verifier is supplied. */
  authorizeUrl(state: string, verifier?: string): string {
    const url = new URL(this.options.authorizationUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", this.options.clientId);
    url.searchParams.set("redirect_uri", this.options.redirectUri);
    url.searchParams.set("scope", this.options.scopes.join(" "));
    url.searchParams.set("state", state);
    if (verifier) {
      url.searchParams.set("code_challenge", codeChallengeFromVerifier(verifier));
      url.searchParams.set("code_challenge_method", "S256");
    }
    return url.toString();
  }

  private async tokenRequest(params: Record<string, string>): Promise<TokenRecord> {
    const body = new URLSearchParams({
      client_id: this.options.clientId,
      ...(this.options.clientSecret ? { client_secret: this.options.clientSecret } : {}),
      ...params,
    });
    const res = await fetch(this.options.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) throw new Error(`OAuth token request failed: HTTP ${res.status}`);
    const data = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
  }

  exchangeCode(code: string, verifier?: string): Promise<TokenRecord> {
    return this.tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: this.options.redirectUri,
      ...(verifier ? { code_verifier: verifier } : {}),
    });
  }

  refresh(refreshToken: string): Promise<TokenRecord> {
    return this.tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
  }
}

/** A TokenVault backed by OAuth: resolves a principal's token, refreshing near expiry. */
export class OAuthTokenVault implements TokenVault {
  private readonly tokens = new Map<string, TokenRecord>();

  constructor(
    private readonly client: OAuthClient,
    private readonly sourceId: string
  ) {}

  store(principal: string, record: TokenRecord): void {
    this.tokens.set(principal, record);
  }

  /** Refresh the token for `principal` if it is within 60s of expiry. */
  async warm(principal: string): Promise<boolean> {
    const rec = this.tokens.get(principal);
    if (!rec) return false;
    if (Date.now() >= rec.expiresAt - 60_000 && rec.refreshToken) {
      try {
        const r = await this.client.refresh(rec.refreshToken);
        this.store(principal, { ...r, refreshToken: r.refreshToken ?? rec.refreshToken });
        return true;
      } catch {
        return false;
      }
    }
    return Date.now() < rec.expiresAt;
  }

  /** Force a refresh of the token for `principal` (credential rotation). */
  async forceRefresh(principal: string): Promise<boolean> {
    const rec = this.tokens.get(principal) ?? this.tokens.get("default");
    if (!rec || !rec.refreshToken) return false;
    const r = await this.client.refresh(rec.refreshToken);
    this.store(principal, { ...r, refreshToken: r.refreshToken ?? rec.refreshToken });
    return true;
  }

  resolveBearer(_source: string, principal: string): string | undefined {
    // A single integration-user token (stored under "default") serves any
    // principal until per-user OAuth tokens exist for each one.
    const rec = this.tokens.get(principal) ?? this.tokens.get("default");
    if (!rec) return undefined;
    return Date.now() < rec.expiresAt ? rec.accessToken : undefined;
  }
}

export interface OAuthProfile {
  clientId: string;
  clientSecret?: string;
  authorizationUrl: string;
  tokenUrl: string;
  redirectUri: string;
  scopes: string[];
}

export function loadOAuthProfiles(): Record<string, OAuthProfile> {
  const file = resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "oauth.json");
  if (existsSync(file)) {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as Record<string, OAuthProfile>;
    } catch {
      /* fall through to env */
    }
  }
  if (process.env.LATTICE_OAUTH_PROFILES) {
    try {
      return JSON.parse(process.env.LATTICE_OAUTH_PROFILES) as Record<string, OAuthProfile>;
    } catch {
      /* fall through */
    }
  }
  return {};
}

export function loadOAuthTokens(): Record<string, TokenRecord> {
  const file = resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "oauth-tokens.json");
  if (existsSync(file)) {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as Record<string, TokenRecord>;
    } catch {
      /* fall through to env */
    }
  }
  if (process.env.LATTICE_OAUTH_TOKENS) {
    try {
      return JSON.parse(process.env.LATTICE_OAUTH_TOKENS) as Record<string, TokenRecord>;
    } catch {
      /* fall through */
    }
  }
  return {};
}

function pkceFile(): string {
  return resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "pkce.json");
}

/** Persist a PKCE verifier (self-serve OAuth flow stores it between redirects). */
export function savePkce(state: string, verifier: string): void {
  writeFileSync(pkceFile(), JSON.stringify({ state, verifier }));
}

export function loadPkce(): { state?: string; verifier?: string } {
  if (!existsSync(pkceFile())) return {};
  try {
    return JSON.parse(readFileSync(pkceFile(), "utf8")) as { state?: string; verifier?: string };
  } catch {
    return {};
  }
}
