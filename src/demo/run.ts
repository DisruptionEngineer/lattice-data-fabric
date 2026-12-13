// Interactive demo: boots the fabric and runs the showcase queries so you can
// see the zero-copy federation, source-of-truth resolution, and cost model live.
// Run with `npm run demo`.

import { Fabric } from "../fabric.js";

const RULE = "=".repeat(72);

async function main(): Promise<void> {
  const fabric = await Fabric.start();

  console.log(`\n${RULE}`);
  console.log("1. SOURCE-OF-TRUTH REGISTRY (the control plane, not a storage layer)");
  console.log(RULE);
  const cat = fabric.catalogInfo();
  console.log(JSON.stringify(cat.ownership, null, 2));

  console.log(`\n${RULE}`);
  console.log("2. ZERO-COPY FEDERATED QUERY (3 vendors, live, nothing copied)");
  console.log(RULE);
  const q = await fabric.query(
    "SELECT customer.name, customer.region, product.name, product.category, order.amount, order.status " +
      "FROM order " +
      "JOIN customer ON order.customer_id = customer.id " +
      "JOIN product ON order.product_id = product.id " +
      "WHERE order.status = 'paid'"
  );
  console.table(q.rows);
  console.log("\nProvenance — where every column actually came from:");
  for (const p of q.provenance) {
    console.log(
      `  ${p.entity.padEnd(9)} -> ${p.source.padEnd(9)} ${p.resource.padEnd(14)} ` +
        `(${p.rowsFetched} rows, ${p.bytes} B, cacheHit=${p.cacheHit})`
    );
  }
  console.log(`\n  Cost: ${JSON.stringify(q.cost)}`);

  console.log(`\n${RULE}`);
  console.log("3. THE STALE DUPLICATE COPY IS NEVER SERVED");
  console.log(RULE);
  console.log(JSON.stringify(fabric.sourceOfTruthInfo("customer"), null, 2));

  console.log(`\n${RULE}`);
  console.log("4. COST REPORT (bytes moved, egress, cache savings)");
  console.log(RULE);
  console.log(JSON.stringify(fabric.costReport(), null, 2));

  await fabric.shutdown();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
