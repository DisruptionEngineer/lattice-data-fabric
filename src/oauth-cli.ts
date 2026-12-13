// OAuth CLI: generate an authorization URL and exchange a code for tokens,
// driven by config/oauth.json profiles.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { OAuthClient } from "./oauth.js";

function loadProfiles(): Record<string, {
  clientId: string;
  clientSecret?: string;
  authorizationUrl: string;
  tokenUrl: string;
  redirectUri: string;
  scopes: string[];
}> {
  const file = resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "oauth.json");
  if (!existsSync(file)) throw new Error("no config/oauth.json");
  return JSON.parse(readFileSync(file, "utf8"));
}

async function main(): Promise<void> {
  const [, , cmd, source, code] = process.argv;
  const profiles = loadProfiles();
  const p = profiles[source ?? ""];
  if (!p) throw new Error(`no oauth profile '${source}'`);

  const client = new OAuthClient({
    clientId: p.clientId,
    clientSecret: p.clientSecret,
    authorizationUrl: p.authorizationUrl,
    tokenUrl: p.tokenUrl,
    redirectUri: p.redirectUri,
    scopes: p.scopes,
  });

  if (cmd === "authorize") {
    process.stdout.write(client.authorizeUrl("lattice-" + Date.now()) + "\n");
  } else if (cmd === "exchange" && code) {
    const token = await client.exchangeCode(code);
    process.stdout.write(JSON.stringify(token, null, 2) + "\n");
  } else {
    process.stderr.write("usage: oauth-cli <authorize|exchange> <source> [code]\n");
    process.exit(1);
  }
}

main().catch((e) => {
  process.stderr.write(String(e) + "\n");
  process.exit(1);
});
