import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { getCatalogEntry } from "../catalog/registry";
import { buildModelMap } from "../models/evaluate";
import type { ModelDef } from "../models/types";
import { parseSceneJSON } from "./schema";
import * as retile from "./retile";
import type { Connections } from "../catalog/types";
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
 * Mutations are undoable via whole-document snapshots (cap 100);
 * a stroke (e.g. road drawing) opens one frame so the drag is one undo step.
 */
const UNDO_LIMIT = 100;

export class SceneDocument {
  readonly scene: Scene;
  private data: SceneJSON;
  /** Embedded ModelDefs indexed by id — refreshed by rebuildAll. */
  private modelMap: ReadonlyMap<string, ModelDef> = new Map();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private undoFrame: string | null = null;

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
      // Materials are shared via the scene-scoped cache — never dispose them here.
      mesh.dispose(false, false);
      if (
        parent &&
        parent.getClassName?.() === "TransformNode" &&
        parent.getChildMeshes(false).length === 0
      ) {
        parent.dispose();
      }
    }
  }

  private spawnMesh(entity: EntityInstance): void {
    const entry = getCatalogEntry(entity.type);
    entry.create({ scene: this.scene, models: this.modelMap }, entity);
  }

  rebuildEntity(id: string): void {
    const entity = this.getEntity(id);
    this.disposeEntityMeshes(id);
    if (entity) {
      this.spawnMesh(entity);
    }
  }

  rebuildAll(): void {
    this.modelMap = buildModelMap(this.data.models);
    for (const mesh of [...this.scene.meshes]) {
      const meta = mesh.metadata as { entityId?: string } | null;
      if (meta?.entityId) {
        mesh.dispose(false, false);
      }
    }
    for (const node of [...this.scene.transformNodes]) {
      if (node.metadata && typeof node.metadata === "object") {
        const meta = node.metadata as { entityId?: string };
        if (meta.entityId) {
          node.dispose();
        }
      }
    }
    for (const entity of this.data.entities) {
      this.spawnMesh(entity);
    }
  }

  // --- Embedded model recipes (model editor) ------------------------------

  /** ModelDefs embedded in this map (palette + model_ref resolution). */
  models(): readonly ModelDef[] {
    return this.data.models ?? [];
  }

  getModel(id: string): ModelDef | undefined {
    return this.modelMap.get(id);
  }

  /**
   * Embed (or replace) a ModelDef so `model_ref` entities can render it.
   * Undoable; entities referencing the id rebuild immediately.
   */
  upsertModel(def: ModelDef): void {
    this.pushUndo();
    if (!this.data.models) this.data.models = [];
    const idx = this.data.models.findIndex((m) => m.id === def.id);
    if (idx >= 0) {
      this.data.models[idx] = def;
    } else {
      this.data.models.push(def);
    }
    this.modelMap = buildModelMap(this.data.models);
    for (const entity of this.data.entities) {
      if (entity.type === "model_ref" && entity.params?.model === def.id) {
        this.rebuildEntity(entity.id);
      }
    }
  }

  addEntity(
    type: CatalogTypeId,
    gx: number,
    gz: number,
    rotY: RotY = 0,
    params?: EntityParams,
  ): EntityInstance {
    const entry = getCatalogEntry(type);
    const outerFrameOpen = this.undoFrame !== null;
    if (!outerFrameOpen) this.openUndoFrame();
    // Base layer owns the cell: placing a new base part replaces the old one.
    let roadLeft = false;
    if (entry.layer === "base") {
      const conflicts = this.data.entities.filter(
        (e) =>
          e.gx === gx &&
          e.gz === gz &&
          getCatalogEntry(e.type).layer === "base",
      );
      for (const c of conflicts) {
        if (c.type.startsWith("road_")) roadLeft = true;
        this.removeEntity(c.id);
      }
    }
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
    // A road just left this cell (replaced by a base): re-tile its four
    // neighbors so the network never keeps stale shapes — same guarantee
    // as deletion (§15.4). Runs after the new entity lands so neighbors
    // see the final state (a new road counts, a grass/plaza gap gets stubs).
    if (roadLeft) this.retileRoadNeighborsOf(gx, gz);
    if (!outerFrameOpen) this.closeUndoFrame();
    return entity;
  }

  removeEntity(id: string): boolean {
    const idx = this.data.entities.findIndex((e) => e.id === id);
    if (idx < 0) return false;
    this.pushUndo();
    this.data.entities.splice(idx, 1);
    this.disposeEntityMeshes(id);
    return true;
  }

  /**
   * Delete an entity; deleting a road re-tiles its four neighbors so the
   * network never keeps stale shapes (§15.4). Removal + retiling commit as
   * one undo step. If a stroke frame is already open, work inside it and
   * leave its lifecycle alone.
   */
  removeEntityRetilingRoads(id: string): boolean {
    const entity = this.getEntity(id);
    const isRoad = entity !== undefined && entity.type.startsWith("road_");
    const outerFrameOpen = this.undoFrame !== null;
    if (!outerFrameOpen) this.openUndoFrame();
    const ok = this.removeEntity(id);
    if (ok && isRoad && entity) {
      retile.retileRoadNeighborsOf(this, entity.gx, entity.gz);
    }
    if (!outerFrameOpen) this.closeUndoFrame();
    return ok;
  }

  setGridPosition(id: string, gx: number, gz: number): void {
    const entity = this.getEntity(id);
    if (!entity) return;
    if (entity.gx === gx && entity.gz === gz) return;
    this.pushUndo();
    entity.gx = Math.round(gx);
    entity.gz = Math.round(gz);
    this.rebuildEntity(id);
  }

  setRotY(id: string, rotY: RotY): void {
    const entity = this.getEntity(id);
    if (!entity) return;
    const snapped = snapRotY(rotY);
    if (entity.rotY === snapped) return;
    this.pushUndo();
    entity.rotY = snapped;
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
    const next =
      params && Object.keys(params).length > 0 ? { ...params } : undefined;
    const same =
      next === undefined
        ? entity.params === undefined
        : JSON.stringify(entity.params ?? {}) === JSON.stringify(next);
    if (same) return;
    this.pushUndo();
    if (next) {
      entity.params = next;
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

  // --- Undo / redo -------------------------------------------------------

  private snapshot(): string {
    return JSON.stringify(this.data);
  }

  private commitUndo(snap: string): void {
    this.undoStack.push(snap);
    if (this.undoStack.length > UNDO_LIMIT) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  private pushUndo(): void {
    if (this.undoFrame !== null) return; // stroke open → one entry for the whole frame
    this.commitUndo(this.snapshot());
  }

  /** Begin a stroke: all mutations until closeUndoFrame() become one undo step. */
  openUndoFrame(): void {
    if (this.undoFrame === null) {
      this.undoFrame = this.snapshot();
    }
  }

  /** End a stroke; commits the frame only if the document actually changed. */
  closeUndoFrame(): void {
    if (this.undoFrame === null) return;
    const snap = this.undoFrame;
    this.undoFrame = null;
    if (snap !== this.snapshot()) {
      this.commitUndo(snap);
    }
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    if (this.undoFrame !== null) this.closeUndoFrame();
    const snap = this.undoStack.pop();
    if (snap === undefined) return false;
    this.redoStack.push(this.snapshot());
    this.data = JSON.parse(snap) as SceneJSON;
    this.rebuildAll();
    return true;
  }

  redo(): boolean {
    const snap = this.redoStack.pop();
    if (snap === undefined) return false;
    this.undoStack.push(this.snapshot());
    this.data = JSON.parse(snap) as SceneJSON;
    this.rebuildAll();
    return true;
  }

  // --- Lookups for auto-tiling --------------------------------------------

  /** Base-layer entity occupying a cell, if any. */
  getBaseEntityAt(gx: number, gz: number): EntityInstance | undefined {
    return this.data.entities.find(
      (e) => e.gx === gx && e.gz === gz && getCatalogEntry(e.type).layer === "base",
    );
  }

  /** Road entity occupying a cell, if any (roads are base layer). */
  getRoadAt(gx: number, gz: number): EntityInstance | undefined {
    const e = this.getBaseEntityAt(gx, gz);
    return e !== undefined && e.type.startsWith("road_") ? e : undefined;
  }

  /** Swap an entity's type and rotation in place (id and params survive). */
  changeType(id: string, type: CatalogTypeId, rotY: RotY): void {
    const entity = this.getEntity(id);
    if (!entity) return;
    if (entity.type === type && entity.rotY === rotY) return;
    this.pushUndo();
    entity.type = type;
    entity.rotY = rotY;
    this.rebuildEntity(id);
  }

  // --- Road auto-tiling (pure logic in scene/retile.ts) -------------------

  /** Interfaces the road at this cell should have, per strict reciprocity. */
  roadMaskForCell(gx: number, gz: number): Connections {
    return retile.roadMaskForCell(this, gx, gz);
  }

  /** Re-pick the road at one cell to match its neighbors (no-op if clean). */
  retileRoadAt(gx: number, gz: number): void {
    retile.retileRoadAt(this, gx, gz);
  }

  /** Re-tile the four neighbors of a cell the road just left. */
  retileRoadNeighborsOf(gx: number, gz: number): void {
    retile.retileRoadNeighborsOf(this, gx, gz);
  }

  exportPretty(): string {
    return sceneToPrettyJSON(this.data);
  }

  replaceFromJSON(raw: unknown): void {
    this.pushUndo();
    this.data = parseSceneJSON(structuredClone(raw)) as SceneJSON;
    this.rebuildAll();
  }
}
