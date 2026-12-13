// "Same agent, add gateway" demo: run the identical set of agent queries twice —
// once with the cache off (baseline) and once with the gateway's permission-scoped
// cache on — and show the vendor API calls drop without changing a single query.
//
//   npm run gateway

import { Fabric } from "../fabric.js";

const TECH = "SELECT Id, Name FROM account WHERE Industry = 'Technology'";
const EMEA = "SELECT id, name, email FROM customer WHERE region = 'EMEA'";

function workload(): Array<{ sql: string; principal: string }> {
  const w: Array<{ sql: string; principal: string }> = [];
  // alice's agent loops over the Technology accounts and EMEA customers.
  for (let i = 0; i < 5; i++) w.push({ sql: TECH, principal: "alice" });
  for (let i = 0; i < 4; i++) w.push({ sql: EMEA, principal: "alice" });
  // bob's agent hits the same Technology list twice.
  w.push({ sql: TECH, principal: "bob" });
  w.push({ sql: TECH, principal: "bob" });
  return w;
}

async function run(
  fabric: Fabric,
  label: string,
  cacheEnabled: boolean
): Promise<{ apiCalls: number; fetches: number; hits: number }> {
  let apiCalls = 0;
  let fetches = 0;
  let hits = 0;
  for (const w of workload()) {
    const r = await fabric.query(w.sql, { principal: w.principal, cacheEnabled });
    apiCalls += r.cost.totalApiCalls;
    for (const f of r.provenance) {
      fetches += 1;
      if (f.cacheHit) hits += 1;
    }
  }
  console.log(`${label}: ${apiCalls} vendor API calls (${fetches} fetches, ${hits} cache hits)`);
  return { apiCalls, fetches, hits };
}

async function main(): Promise<void> {
  const fabric = await Fabric.start();
  const wl = workload();
  console.log(`Workload: ${wl.length} agent queries — the exact same set, run twice.\n`);

  const before = await run(fabric, "BEFORE gateway (cache off)      ", false);
  const after = await run(fabric, "AFTER  gateway (cache on, per-user)", true);

  const reduction = before.apiCalls === 0 ? 0 : 1 - after.apiCalls / before.apiCalls;
  console.log(`\nSame ${wl.length} queries, zero query changes:`);
  console.log(`  vendor API calls : ${before.apiCalls} -> ${after.apiCalls}`);
  console.log(`  reduction        : ${(reduction * 100).toFixed(0)}%`);
  console.log(`\n  (Each 'before' call would count against a SaaS org's daily allocation,`);
  console.log(`   e.g. Salesforce's 100k calls/day + ~1k per user license.)`);

  await fabric.shutdown();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
