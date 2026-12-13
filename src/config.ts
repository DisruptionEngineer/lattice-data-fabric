// Loads the declarative catalog (the "source-of-truth registry") from JSON,
// with environment-variable overrides for paths and demo ports.

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { CatalogSpec } from "./types.js";

const here = dirname(fileURLToPath(import.meta.url));

/** Project root = the data-fabric folder (dist/ and src/ both live under it). */
export function projectRoot(): string {
  // process.cwd() is the project root when launched via `npm start`.
  // Fall back to the source tree location if launched from elsewhere.
  return process.env.LATTICE_HOME ?? process.cwd();
}

export function defaultCatalogPath(): string {
  return resolve(projectRoot(), "config", "catalog.json");
}

export function defaultDataDir(): string {
  return resolve(projectRoot(), "data");
}

function resolveSecret(ref: { kind: "env"; key: string }): string | undefined {
  return process.env[ref.key];
}

/**
 * Load and minimally normalize the catalog. Resolves relative file paths and
 * injects secret references (never the secret values themselves into config).
 */
export function loadCatalog(path = process.env.LATTICE_CONFIG ?? defaultCatalogPath()): CatalogSpec {
  const raw = readFileSync(path, "utf8");
  const spec = JSON.parse(raw) as CatalogSpec;

  const dataDir = process.env.LATTICE_DATA_DIR ?? defaultDataDir();

  for (const source of spec.sources) {
    // Per-source endpoint override: LATTICE_ENDPOINT_<SOURCE_ID> (e.g. point the
    // salesforce source at a live org instead of the loopback mock vendor).
    const endpointOverride = process.env[`LATTICE_ENDPOINT_${source.id.toUpperCase()}`];
    if (endpointOverride) source.endpoint = endpointOverride;

    if (source.type === "file" && source.path) {
      const isAbsolute =
        source.path.startsWith("/") ||
        source.path.startsWith("\\\\") ||
        /^[A-Za-z]:/.test(source.path);
      source.path = isAbsolute ? resolve(source.path) : resolve(dataDir, source.path);
    }
    // Materialize secret references for connectors (read at query time).
    if (source.auth?.secretRef) {
      const secret = resolveSecret(source.auth.secretRef);
      if (secret) {
        (source.auth as { secretValue?: string }).secretValue = secret;
      }
    }
  }

  return spec;
}
