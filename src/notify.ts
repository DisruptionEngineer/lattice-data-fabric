// Proactive notification: push alerts to a webhook (Slack, Discord, or any HTTP
// endpoint). Set LATTICE_ALERT_WEBHOOK to enable.

export async function notifyWebhook(url: string, payload: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function alertWebhookUrl(): string | undefined {
  return process.env.LATTICE_ALERT_WEBHOOK || undefined;
}
