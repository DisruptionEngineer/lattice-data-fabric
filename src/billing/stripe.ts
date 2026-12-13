// Stripe billing client (zero-dep, REST over fetch). Supports the flows the
// control plane needs: create a customer, a price/subscription, report metered
// usage (share-of-savings), and draft a one-off invoice (flat pilot fee).
//
// `mock: true` (or a key starting with "mock_") returns synthetic ids without
// network access, so the whole control plane is testable before real keys exist.

export interface StripeClientOptions {
  secretKey: string;
  apiBase?: string;
  mock?: boolean;
}

export class StripeClient {
  private seq = 0;
  readonly mock: boolean;
  private readonly key: string;
  private readonly base: string;
  /** Total metered quantity reported per subscription item (visible for tests). */
  readonly reportedUsage = new Map<string, number>();

  constructor(opts: StripeClientOptions) {
    this.mock = opts.mock ?? opts.secretKey.startsWith("mock_");
    this.key = opts.secretKey;
    this.base = (opts.apiBase ?? "https://api.stripe.com/v1").replace(/\/$/, "");
  }

  private id(prefix: string): string {
    this.seq += 1;
    return this.mock ? `${prefix}_mock_${this.seq}` : `${prefix}_${this.seq}`;
  }

  private async req(method: "POST", path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
    if (this.mock) return { id: this.id("obj"), object: "mock" };
    const res = await fetch(this.base + path, {
      method,
      headers: { Authorization: `Bearer ${this.key}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    });
    if (!res.ok) {
      throw new Error(`stripe ${method} ${path} -> HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  async createCustomer(name: string, email: string): Promise<{ id: string }> {
    const r = await this.req("POST", "/customers", { name, email });
    return { id: String(r.id) };
  }

  async createProduct(name: string): Promise<{ id: string }> {
    const r = await this.req("POST", "/products", { name });
    return { id: String(r.id) };
  }

  async createPrice(productId: string, unitAmountCents: number, interval = "month"): Promise<{ id: string }> {
    const r = await this.req("POST", "/prices", {
      product: productId,
      currency: "usd",
      unit_amount: String(unitAmountCents),
      "recurring[interval]": interval,
    });
    return { id: String(r.id) };
  }

  async createSubscription(customerId: string, priceId: string): Promise<{ id: string; itemId: string }> {
    const r = await this.req("POST", "/subscriptions", {
      customer: customerId,
      "items[0][price]": priceId,
    });
    const items = (r as { items?: { data?: Array<{ id: string }> } }).items?.data;
    const itemId = items?.[0]?.id ?? this.id("si");
    return { id: String(r.id), itemId };
  }

  async reportUsage(subscriptionItemId: string, quantity: number): Promise<void> {
    this.reportedUsage.set(subscriptionItemId, (this.reportedUsage.get(subscriptionItemId) ?? 0) + quantity);
    await this.req("POST", `/subscription_items/${subscriptionItemId}/usage_records`, {
      quantity: String(quantity),
      action: "increment",
    });
  }

  /** Draft a one-off invoice (flat pilot fee): an invoice item + a draft invoice. */
  async createInvoice(customerId: string, amountUsd: number, description: string): Promise<{ id: string }> {
    await this.req("POST", "/invoiceitems", {
      customer: customerId,
      amount: String(amountUsd),
      currency: "usd",
      description,
    });
    const r = await this.req("POST", "/invoices", { customer: customerId, auto_advance: "false" });
    return { id: String(r.id) };
  }
}

/** Build a client from env: STRIPE_SECRET_KEY, STRIPE_MOCK, STRIPE_API_BASE. */
export function createStripeClient(): StripeClient {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!key) {
    return new StripeClient({ secretKey: "mock_key", mock: true });
  }
  return new StripeClient({
    secretKey: key,
    apiBase: process.env.STRIPE_API_BASE,
    mock: process.env.STRIPE_MOCK === "1",
  });
}
