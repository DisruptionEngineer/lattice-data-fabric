// Capture CLI: record live fetches through the fabric into a CaptureEvent JSONL.
//
//   npm run capture -- --workload data/workload.jsonl --out data/traffic.jsonl
//   npm run capture -- --scope alice --source crm
//
// A workload file is JSONL of { "sql": "...", "principal": "..." } lines. Without
// --workload, a built-in demo workload is used.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runCapture } from "./capture.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function defaultOut(): string {
  return resolve(process.env.LATTICE_HOME ?? process.cwd(), "data", "traffic.jsonl");
}

const DEMO_WORKLOAD: Array<{ sql: string; principal: string }> = [
  { sql: "SELECT Id, Name FROM account WHERE Industry = 'Technology'", principal: "alice" },
  { sql: "SELECT Id, Name FROM account WHERE Industry = 'Technology'", principal: "alice" },
  { sql: "SELECT Id, Name FROM account WHERE Industry = 'Technology'", principal: "alice" },
  { sql: "SELECT id, name, email FROM customer WHERE region = 'EMEA'", principal: "alice" },
  { sql: "SELECT id, name, email FROM customer WHERE region = 'EMEA'", principal: "alice" },
  { sql: "SELECT Id, Name FROM account WHERE Industry = 'Technology'", principal: "bob" },
];

async function main(): Promise<void> {
  const workloadPath = arg("--workload");
  const out = arg("--out") ?? defaultOut();
  const scope = arg("--scope");
  const source = arg("--source");
  const append = process.argv.includes("--append");

  let workload: Array<{ sql: string; principal: string }>;
  if (workloadPath && existsSync(workloadPath)) {
    workload = readFileSync(workloadPath, "utf8")
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as { sql: string; principal: string });
  } else {
    workload = DEMO_WORKLOAD;
    if (workloadPath) console.error(`[capture] workload not found: ${workloadPath}; using demo workload`);
  }

  const events = await runCapture({ workload, out, scope, source, append });
  console.log(
    `[capture] recorded ${events.length} source-fetch events` +
      (scope ? ` (principal=${scope})` : "") +
      (source ? ` (source=${source})` : "") +
      ` -> ${out}`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
