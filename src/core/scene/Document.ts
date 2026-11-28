import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { getCatalogEntry } from "../catalog/registry";
import { parseSceneJSON } from "./schema";
import {
  GRID_SIZE,
  gridToWorld,
  type CatalogTypeId,
  type EntityInstance,
  type EntityParams,
  type RotY,
  type SceneJSON,
} from "./types";
import { sceneToPrettyJSON } from "./exportScene";

let idSeq = 0;

export function newEntityId(prefix = "e"): string {
  idSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${idSeq}`;
}

function snapRotY(deg: number): RotY {
  const n = ((Math.round(deg / 90) % 4) + 4) % 4;
  return (n * 90) as RotY;
}

/**
 * In-memory SceneJSON is the source of truth.
 * Meshes are disposable previews linked by metadata.entityId.
 */
export class SceneDocument {
  readonly scene: Scene;
  private data: SceneJSON;
  private primary = new Map<string, AbstractMesh>();

  constructor(scene: Scene, initial: unknown) {
    this.scene = scene;
    this.data = parseSceneJSON(
      structuredClone(initial),
    ) as SceneJSON;
    this.rebuildAll();
  }

  get json(): SceneJSON {
    return this.data;
  }

  get entityCount(): number {
    return this.data.entities.length;
  }

  getEntity(id: string): EntityInstance | undefined {
    return this.data.entities.find((e) => e.id === id);
  }

  listEntities(): readonly EntityInstance[] {
    return this.data.entities;
  }

  getPrimaryMesh(id: string): AbstractMesh | undefined {
    return this.primary.get(id);
  }

  private disposeEntityMeshes(entityId: string): void {
    const doomed: AbstractMesh[] = [];
    for (const mesh of this.scene.meshes) {
      const meta = mesh.metadata as { entityId?: string } | null;
      if (meta?.entityId === entityId) {
        doomed.push(mesh);
      }
    }
    for (const mesh of doomed) {
      const parent = mesh.parent;
      mesh.dispose(false, true);
      if (
        parent &&
        parent.getClassName?.() === "TransformNode" &&
        parent.getChildMeshes(false).length === 0
      ) {
        parent.dispose();
      }
    }
    this.primary.delete(entityId);
  }

  private spawnMesh(entity: EntityInstance): AbstractMesh {
    const entry = getCatalogEntry(entity.type);
    const mesh = entry.create({ scene: this.scene }, entity);
    this.primary.set(entity.id, mesh);
    return mesh;
  }

  rebuildEntity(id: string): void {
    const entity = this.getEntity(id);
    this.disposeEntityMeshes(id);
    if (entity) {
      this.spawnMesh(entity);
    }
  }

  rebuildAll(): void {
    for (const id of [...this.primary.keys()]) {
      this.disposeEntityMeshes(id);
    }
    this.primary.clear();
    for (const entity of this.data.entities) {
      this.spawnMesh(entity);
    }
  }

  addEntity(
    type: CatalogTypeId,
    gx: number,
    gz: number,
    rotY: RotY = 0,
    params?: EntityParams,
  ): EntityInstance {
    const entity: EntityInstance = {
      id: newEntityId(type),
      type,
      gx,
      gz,
      rotY,
      ...(params ? { params } : {}),
    };
    this.data.entities.push(entity);
    this.spawnMesh(entity);
    return entity;
  }

  removeEntity(id: string): boolean {
    const idx = this.data.entities.findIndex((e) => e.id === id);
    if (idx < 0) return false;
    this.data.entities.splice(idx, 1);
    this.disposeEntityMeshes(id);
    return true;
  }

  setGridPosition(id: string, gx: number, gz: number): void {
    const entity = this.getEntity(id);
    if (!entity) return;
    entity.gx = Math.round(gx);
    entity.gz = Math.round(gz);
    this.rebuildEntity(id);
  }

  setRotY(id: string, rotY: RotY): void {
    const entity = this.getEntity(id);
    if (!entity) return;
    entity.rotY = snapRotY(rotY);
    this.rebuildEntity(id);
  }

  rotateCW(id: string): void {
    const entity = this.getEntity(id);
    if (!entity) return;
    this.setRotY(id, snapRotY(entity.rotY + 90));
  }

  setParams(id: string, params: EntityParams | undefined): void {
    const entity = this.getEntity(id);
    if (!entity) return;
    if (params && Object.keys(params).length > 0) {
      entity.params = { ...params };
    } else {
      delete entity.params;
    }
    this.rebuildEntity(id);
  }

  /** World XZ → integer grid cell (cell center convention). */
  worldToGrid(x: number, z: number): { gx: number; gz: number } {
    return {
      gx: Math.round(x / GRID_SIZE),
      gz: Math.round(z / GRID_SIZE),
    };
  }

  entityWorldPos(id: string): { x: number; y: number; z: number } | null {
    const entity = this.getEntity(id);
    if (!entity) return null;
    return gridToWorld(entity.gx, entity.gz);
  }

  exportPretty(): string {
    return sceneToPrettyJSON(this.data);
  }

  replaceFromJSON(raw: unknown): void {
    this.data = parseSceneJSON(structuredClone(raw)) as SceneJSON;
    this.rebuildAll();
  }
}
