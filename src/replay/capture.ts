// Capture: record live source fetches through the fabric into a CaptureEvent
// JSONL for offline replay. Each federated query decomposes into its source
// fetches; the executor's capture hook records each one with its live answer,
// bytes, and as-of time.

import { appendFileSync, writeFileSync } from "node:fs";
import { Fabric } from "../fabric.js";
import type { CaptureEvent } from "./types.js";

export interface CaptureOptions {
  workload: Array<{ sql: string; principal: string }>;
  out: string;
  /** Keep only events from this principal. */
  scope?: string;
  /** Keep only events from this source. */
  source?: string;
  /** Append to an existing file instead of overwriting. */
  append?: boolean;
}

export interface CaptureFilters {
  scope?: string;
  source?: string;
}

/** Run a workload against an already-booted fabric and collect the captures. */
export async function captureFromFabric(
  fabric: Fabric,
  workload: Array<{ sql: string; principal: string }>,
  filters: CaptureFilters = {}
): Promise<CaptureEvent[]> {
  const events: CaptureEvent[] = [];
  const onCapture = (e: CaptureEvent) => {
    if (filters.scope && e.principal !== filters.scope) return;
    if (filters.source && e.source !== filters.source) return;
    events.push(e);
  };
  for (const w of workload) {
    // Cache disabled: capture mode records every live fetch, never serves cache.
    await fabric.query(w.sql, { principal: w.principal, cacheEnabled: false, capture: onCapture });
  }
  return events;
}

/** Boot a fabric, capture, write the JSONL, and shut down (CLI entry). */
export async function runCapture(opts: CaptureOptions): Promise<CaptureEvent[]> {
  const fabric = await Fabric.start();
  try {
    const events = await captureFromFabric(fabric, opts.workload, {
      scope: opts.scope,
      source: opts.source,
    });
    const text = events.length ? events.map((e) => JSON.stringify(e)).join("\n") + "\n" : "";
    if (opts.append) appendFileSync(opts.out, text, "utf8");
    else writeFileSync(opts.out, text, "utf8");
    return events;
  } finally {
    await fabric.shutdown();
  }
}
