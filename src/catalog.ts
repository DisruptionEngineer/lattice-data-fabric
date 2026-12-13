// The source-of-truth registry: resolves entities to their owning source and
// exposes the known replica (duplicate copy) graph. This is the "control plane"
// that knows WHERE the truth lives without storing the data itself.

import type { CatalogSpec, EntitySpec, SourceSpec } from "./types.js";

export interface SourceOfTruthInfo {
  entity: string;
  source: SourceSpec;
  entitySpec: EntitySpec;
  /** Duplicate copies of this entity that must not be treated as truth. */
  replicas: NonNullable<EntitySpec["replicas"]>;
}

export class Catalog {
  readonly spec: CatalogSpec;
  private readonly entities = new Map<string, EntitySpec>();
  private readonly sources = new Map<string, SourceSpec>();

  constructor(spec: CatalogSpec) {
    this.spec = spec;
    for (const s of spec.sources) this.sources.set(s.id, s);
    for (const e of spec.entities) this.entities.set(e.name, e);
    this.validate();
  }

  private validate(): void {
    for (const e of this.entities.values()) {
      if (!this.sources.has(e.sourceOfTruth)) {
        throw new Error(
          `entity '${e.name}' points at unknown source-of-truth '${e.sourceOfTruth}'`
        );
      }
      for (const r of e.replicas ?? []) {
        if (!this.sources.has(r.source)) {
          throw new Error(`entity '${e.name}' lists unknown replica source '${r.source}'`);
        }
      }
    }
  }

  listSources(): SourceSpec[] {
    return [...this.sources.values()];
  }

  listEntities(): EntitySpec[] {
    return [...this.entities.values()];
  }

  getSource(id: string): SourceSpec {
    const s = this.sources.get(id);
    if (!s) throw new Error(`unknown source '${id}'`);
    return s;
  }

  getEntity(name: string): EntitySpec {
    const e = this.entities.get(name);
    if (!e) throw new Error(`unknown entity '${name}'`);
    return e;
  }

  /** Resolve an entity to its single source of truth plus its replicas. */
  sourceOfTruth(entity: string): SourceOfTruthInfo {
    const entitySpec = this.getEntity(entity);
    return {
      entity,
      source: this.getSource(entitySpec.sourceOfTruth),
      entitySpec,
      replicas: entitySpec.replicas ?? [],
    };
  }

  /** Human-readable ownership map: entity -> owning source. */
  ownershipMap(): Record<string, { sourceOfTruth: string; replicas: string[] }> {
    const out: Record<string, { sourceOfTruth: string; replicas: string[] }> = {};
    for (const e of this.entities.values()) {
      out[e.name] = {
        sourceOfTruth: e.sourceOfTruth,
        replicas: (e.replicas ?? []).map((r) => `${r.source}.${r.resource}`),
      };
    }
    return out;
  }
}
