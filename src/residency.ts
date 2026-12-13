// Residency: declare the deployment region and each source's data region, and
// flag any source served from a different region than the gateway.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface ResidencyConfig {
  deploymentRegion: string;
  sources: Record<string, string>;
}

export function loadResidency(): ResidencyConfig {
  const file = resolve(process.env.LATTICE_HOME ?? process.cwd(), "config", "residency.json");
  const def: ResidencyConfig = { deploymentRegion: "us-east", sources: {} };
  if (!existsSync(file)) return def;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<ResidencyConfig>;
    return { deploymentRegion: raw.deploymentRegion ?? "us-east", sources: raw.sources ?? {} };
  } catch {
    return def;
  }
}

export function residencyReport(sourceIds: string[]) {
  const cfg = loadResidency();
  const sources = sourceIds.map((id) => {
    const region = cfg.sources[id] ?? cfg.deploymentRegion;
    return { source: id, region, compliant: region === cfg.deploymentRegion };
  });
  return {
    deploymentRegion: cfg.deploymentRegion,
    sources,
    violations: sources.filter((s) => !s.compliant).map((s) => s.source),
  };
}
