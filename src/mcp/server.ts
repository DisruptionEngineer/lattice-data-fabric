// MCP server over stdio JSON-RPC: reads messages from stdin and writes responses
// to stdout, dispatching through the transport-agnostic dispatcher.

import { readMessages, write } from "./protocol.js";
import { createDispatcher, type DispatcherOptions } from "./dispatch.js";

export function startMcpServer(opts: DispatcherOptions): void {
  const dispatch = createDispatcher(opts);

  readMessages((msg) => {
    void dispatch(msg, process.env.LATTICE_PRINCIPAL ?? "default").then((responses) => {
      for (const r of responses) write(r);
    });
  });

  const shutdown = () => void opts.onShutdown?.();
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
