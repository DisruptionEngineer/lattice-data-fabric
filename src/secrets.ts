// Secret store: retrieve vendor credentials and OAuth tokens from a secret
// manager (Azure Key Vault, HashiCorp Vault agent, or any HTTP secret API)
// instead of a plaintext file or loose env vars.

export interface SecretStore {
  get(name: string): Promise<string | undefined>;
  put(name: string, value: string): Promise<void>;
}

/** Local/dev store backed by process env. No network, no persistence. */
export class EnvSecretStore implements SecretStore {
  async get(name: string): Promise<string | undefined> {
    return process.env[name];
  }
  async put(name: string, value: string): Promise<void> {
    process.env[name] = value;
  }
}

/**
 * Azure Key Vault (REST) and any compatible HTTP secret API. Point `baseUrl` at
 * the vault (https://<vault>.vault.azure.net) and pass a bearer token from a
 * managed identity or service principal via `token`.
 */
export class HttpSecretStore implements SecretStore {
  constructor(
    private readonly baseUrl: string,
    private readonly token?: string,
    private readonly apiVersion = "7.4"
  ) {}

  /** Build the secret URL (public for tests + inspection). */
  url(name: string): string {
    return `${this.baseUrl.replace(/\/$/, "")}/secrets/${encodeURIComponent(name)}?api-version=${this.apiVersion}`;
  }

  private headers(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  async get(name: string): Promise<string | undefined> {
    const res = await fetch(this.url(name), { headers: this.headers() });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`secret store GET '${name}' -> HTTP ${res.status}`);
    const data = (await res.json()) as { value?: string };
    return data.value;
  }

  async put(name: string, value: string): Promise<void> {
    const res = await fetch(this.url(name), {
      method: "PUT",
      headers: { ...this.headers(), "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    });
    if (!res.ok) throw new Error(`secret store PUT '${name}' -> HTTP ${res.status}`);
  }
}

/** Choose a store from config: LATTICE_SECRET_STORE_URL enables the HTTP store. */
export function createSecretStore(): SecretStore {
  const url = process.env.LATTICE_SECRET_STORE_URL;
  if (url) return new HttpSecretStore(url, process.env.LATTICE_SECRET_STORE_TOKEN);
  return new EnvSecretStore();
}
