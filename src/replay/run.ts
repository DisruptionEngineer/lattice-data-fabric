// Replay CLI: generate a synthetic capture log (or read an existing one), then
// run the cache simulator in three modes and print the go/no-go signal.
//
//   npm run replay            generate + replay
//   npm run replay -- --replay   replay the existing data/traffic.jsonl

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateTraffic } from "./generate.js";
import { loadBilling } from "./billing.js";
import { simulate } from "./simulate.js";
import type { CaptureEvent, ReplayReport } from "./types.js";

function trafficPath(): string {
  return (
    process.env.LATTICE_TRAFFIC ??
    resolve(process.env.LATTICE_HOME ?? process.cwd(), "data", "traffic.jsonl")
  );
}

function pct(x: number): string {
  return (x * 100).toFixed(1) + "%";
}

function printReport(r: ReplayReport, label: string): void {
  console.log(`\n── ${label} (${r.mode})`);
  console.log(`   events ${r.totalEvents} | hits ${r.cacheHits} | misses ${r.cacheMisses}`);
  console.log(`   raw call reduction     ${pct(r.rawCallReduction)}`);
  console.log(`   quota-weighted red.    ${pct(r.weightedCallReduction)}   <-- counts toward the go bar (per-user)`);
  console.log(`   served past SLA        ${r.servedPastSla}   (must be 0)`);
  console.log(`   drift within SLA       ${r.mismatches}`);
  console.log(`   breaches (stale+wrong) ${r.breaches}   (must be 0)`);
  if (r.freshnessUnscored > 0) {
    console.log(`   freshness unscored     ${r.freshnessUnscored}   (log lacked response bodies)`);
  }
  for (const s of r.bySource) {
    console.log(
      `     • ${s.source.padEnd(9)} ${s.billing.padEnd(16)} weight ${s.weight.toFixed(1)}  ` +
        `events ${s.events}  hits ${s.hits}  weighted red. ${pct(s.weightedReduction)}`
    );
  }
}

async function main(): Promise<void> {
  const file = trafficPath();
  if (process.argv[2] !== "--replay" || !existsSync(file)) {
    const traffic = generateTraffic();
    writeFileSync(file, traffic.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8");
    console.log(`[replay] wrote ${traffic.length} synthetic capture events -> ${file}`);
  }

  const traffic = readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as CaptureEvent);

  console.log("=== Lattice replay: quota-weighted call reduction + freshness ===");

  const models = loadBilling();
  const scoped = simulate(traffic, models, { scope: "per-user" });
  const shared = simulate(traffic, models, { scope: "shared" });
  const naive = simulate(traffic, models, { scope: "per-user", ttlOverrideMs: Infinity });

  printReport(scoped, "1. per-user scope — the honest number");
  printReport(shared, "2. shared scope — ceiling, NOT counted");
  printReport(naive, "3. per-user, naive no-expiry cache — contrast");

  const go =
    scoped.weightedCallReduction >= 0.5 && scoped.servedPastSla === 0 && scoped.breaches === 0;
  console.log(
    `\n   GO/NO-GO: weighted reduction ${pct(scoped.weightedCallReduction)} (>=50%?), ` +
      `past-SLA ${scoped.servedPastSla} (0?), breaches ${scoped.breaches} (0?) -> ${go ? "GO" : "NOT YET"}`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
