// Entry point: boot the fabric (catalog + connectors + mock vendor), then serve
// MCP over stdio. stdout is reserved for the MCP protocol; logs go to stderr.

import { Fabric } from "./fabric.js";
import { buildTools } from "./mcp/tools.js";
import { startMcpServer } from "./mcp/server.js";

async function main(): Promise<void> {
  const fabric = await Fabric.start();
  startMcpServer({
    name: "lattice-data-fabric",
    version: "0.1.0",
    tools: buildTools(fabric),
    onShutdown: () => fabric.shutdown(),
  });

  const s = fabric.catalog;
  process.stderr.write(
    `[lattice] ready — ${s.spec.fabric.name}\n` +
      `[lattice]   sources : ${s.listSources().map((x) => x.id).join(", ")}\n` +
      `[lattice]   entities: ${s.listEntities().map((x) => x.name).join(", ")}\n` +
      `[lattice]   ownership: ${JSON.stringify(s.ownershipMap())}\n`
  );
}

main().catch((err) => {
  process.stderr.write(`[lattice] fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
  process.exit(1);
});
