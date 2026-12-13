// PII controls: redact PII-looking values from free text (audit query strings,
// error messages) and tag sensitive fields per source.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const CARD = /\b(?:\d[ -]?){13,16}\b/g;
const PHONE = /\+?\d[\d\s().-]{7,}\d/g;

export function maskPii(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(SSN, "[ssn]")
    .replace(CARD, "[card]")
    .replace(PHONE, "[phone]");
}

/** config/pii.json: { "source": ["field", ...] } or { "*": ["email", ...] }. */
export function loadSensitiveFields(): Record<string, string[]> {
  const file = resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "pii.json");
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, string[]>;
  } catch {
    return {};
  }
}

export function isSensitiveField(source: string, field: string): boolean {
  const cfg = loadSensitiveFields();
  const all = [...(cfg["*"] ?? []), ...(cfg[source] ?? [])];
  const f = field.toLowerCase();
  return all.some((s) => {
    const t = s.toLowerCase();
    return f === t || f.includes(t);
  });
}
