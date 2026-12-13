// Ingest CLI: convert a prospect's raw logs into the CaptureEvent JSONL the
// replay harness consumes. Auto-detects the log shape when no --format is given.
//
//   npm run ingest -- --format tool-call --in raw.jsonl --out data/traffic.jsonl
//   npm run ingest -- --format auto --in raw.jsonl
//   cat raw.jsonl | npm run ingest -- --format gateway -

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ingestAgentLogs,
  ingestGatewayLogs,
  ingestVendorLogs,
  ingestAgentToolCalls,
} from "./ingest.js";
import type { CaptureEvent } from "./types.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const ADAPTERS: Record<string, (text: string) => CaptureEvent[]> = {
  agent: ingestAgentLogs,
  gateway: ingestGatewayLogs,
  vendor: ingestVendorLogs,
  "tool-call": ingestAgentToolCalls,
};

function detect(text: string): CaptureEvent[] {
  // Pick the adapter that yields the most events with a recognized source.
  let best: CaptureEvent[] = [];
  let bestScore = -1;
  for (const fn of Object.values(ADAPTERS)) {
    const events = fn(text);
    const score = events.filter((e) => e.source !== "unknown").length;
    if (score > bestScore) {
      bestScore = score;
      best = events;
    }
  }
  return best;
}

function readStdin(): Promise<string> {
  return new Promise((res) => {
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (s += c));
    process.stdin.on("end", () => res(s));
  });
}

async function main(): Promise<void> {
  const format = arg("--format") ?? "auto";
  const inPath = arg("--in");
  const out = arg("--out") ?? resolve(process.env.LATTICE_HOME ?? process.cwd(), "data", "traffic.jsonl");
  const useStdin = !inPath || inPath === "-";

  const text = useStdin
    ? await readStdin()
    : (existsSync(inPath!)
        ? readFileSync(inPath!, "utf8")
        : (console.error(`[ingest] not found: ${inPath}`), process.exit(1), ""));

  if (format !== "auto" && !ADAPTERS[format]) {
    console.error(`[ingest] unknown format '${format}' (agent | gateway | vendor | tool-call | auto)`);
    process.exit(1);
  }

  const events = format === "auto" ? detect(text) : ADAPTERS[format](text);
  writeFileSync(out, events.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8");

  const scored = events.filter((e) => e.freshnessScored).length;
  const anon = events.filter((e) => e.principal.startsWith("__anon__")).length;
  console.log(
    `[ingest] ${format} -> ${events.length} events ` +
      `(${scored} freshness-scored, ${anon} anonymous principals) -> ${out}`
  );
  if (events.length === 0) console.error("[ingest] WARNING: 0 events parsed — check the log shape or try --format auto");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
