import { GizmoManager } from "@babylonjs/core/Gizmos/gizmoManager";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import type { PointerInfo } from "@babylonjs/core/Events/pointerEvents";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { SceneDocument } from "../core/scene/Document";
import type { CatalogTypeId } from "../core/scene/types";
import {
  getCatalogEntry,
  pickRoadType,
  rotateConnections,
} from "../core/catalog/registry";
import type { Connections } from "../core/catalog/types";

export type EditorHostCallbacks = {
  onSelectionChange: (entityId: string | null) => void;
  onDocumentChange: () => void;
};

export type PlaceTool = "road" | null;

function entityIdFromMesh(mesh: AbstractMesh | null | undefined): string | null {
  let cur: AbstractMesh | null | undefined = mesh;
  while (cur) {
    const meta = cur.metadata as { entityId?: string } | null;
    if (meta?.entityId) return meta.entityId;
    const parent = cur.parent;
    cur =
      parent && "getClassName" in parent
        ? (parent as AbstractMesh)
        : null;
  }
  return null;
}

/**
 * Thin editor layer: pick → gizmo on anchor → snap write-back to SceneDocument.
 * The road tool draws strokes across cells; every touched cell (and its
 * neighbors) auto-retiles to match the network via interface masks.
 */
export class EditorHost {
  private readonly sceneRef: Scene;
  private readonly doc: SceneDocument;
  private readonly camera: ArcRotateCamera;
  private readonly cb: EditorHostCallbacks;
  private readonly gizmo: GizmoManager;
  private readonly anchor: AbstractMesh;
  private selectedId: string | null = null;
  private placeType: CatalogTypeId | null = null;
  private placeTool: PlaceTool = null;
  private dragging = false;
  private roadStroke = false;
  private lastStrokeCell: { gx: number; gz: number } | null = null;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerObserver: Observer<PointerInfo> | null = null;

  constructor(
    scene: Scene,
    camera: ArcRotateCamera,
    doc: SceneDocument,
    cb: EditorHostCallbacks,
  ) {
    this.camera = camera;
    this.doc = doc;
    this.cb = cb;
    this.sceneRef = scene;

    this.gizmo = new GizmoManager(scene);
    this.gizmo.positionGizmoEnabled = true;
    this.gizmo.rotationGizmoEnabled = false;
    this.gizmo.scaleGizmoEnabled = false;
    this.gizmo.boundingBoxGizmoEnabled = false;
    this.gizmo.usePointerToAttachGizmos = false;

    this.anchor = MeshBuilder.CreateBox("__edit_anchor", { size: 0.5 }, scene);
    const mat = new StandardMaterial("__edit_anchor_mat", scene);
    mat.diffuseColor = new Color3(0.2, 0.7, 1);
    mat.alpha = 0.45;
    this.anchor.material = mat;
    this.anchor.isVisible = false;
    this.anchor.isPickable = false;

    const posGizmo = this.gizmo.gizmos.positionGizmo;
    if (posGizmo) {
      posGizmo.planarGizmoEnabled = false;
      // Grid editing is 2D — dragging Y is a no-op trap, so hide that axis.
      posGizmo.yGizmo.isEnabled = false;
      posGizmo.onDragStartObservable.add(() => {
        this.dragging = true;
        this.camera.detachControl();
      });
      posGizmo.onDragEndObservable.add(() => {
        this.dragging = false;
        this.camera.attachControl(
          true,
          false,
          true,
        );
        this.commitAnchorToGrid();
      });
    }

    this.pointerObserver = scene.onPointerObservable.add((info) => {
      if (info.type === PointerEventTypes.POINTERDOWN) {
        this.pointerDownX = scene.pointerX;
        this.pointerDownY = scene.pointerY;
        if (this.placeTool === "road" && this.pickCell() !== null) {
          this.beginRoadStroke();
        }
        return;
      }
      if (info.type === PointerEventTypes.POINTERMOVE) {
        if (!this.roadStroke) return;
        const cell = this.pickCell();
        if (cell === null) return;
        if (
          this.lastStrokeCell === null ||
          cell.gx !== this.lastStrokeCell.gx ||
          cell.gz !== this.lastStrokeCell.gz
        ) {
          this.placeRoadAuto(cell.gx, cell.gz);
          this.lastStrokeCell = cell;
          this.cb.onDocumentChange();
        }
        return;
      }

      if (info.type !== PointerEventTypes.POINTERUP) return;
      if (this.roadStroke) {
        this.endRoadStroke();
        return;
      }
      if (this.dragging) return;

      // Ignore camera drag (pan/orbit)
      const dx = scene.pointerX - this.pointerDownX;
      const dy = scene.pointerY - this.pointerDownY;
      if (dx * dx + dy * dy > 16) return;

      const cell = this.pickCell();
      if (cell === null) {
        if (!this.placeType) this.clearSelection();
        return;
      }

      // Place mode: any hit with a point (ground or entity surface)
      if (this.placeType) {
        const created = this.doc.addEntity(this.placeType, cell.gx, cell.gz, 0);
        this.placeType = null;
        this.select(created.id);
        this.cb.onDocumentChange();
        return;
      }

      const pick = scene.pick(scene.pointerX, scene.pointerY);
      const mesh = pick?.pickedMesh;
      if (!mesh || mesh.name.startsWith("__")) {
        this.clearSelection();
        return;
      }

      const id = entityIdFromMesh(mesh);
      if (id) {
        this.select(id);
      } else {
        this.clearSelection();
      }
    });

    window.addEventListener("keydown", this.onKeyDown);
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    if (this.pointerObserver) {
      this.sceneRef.onPointerObservable.remove(this.pointerObserver);
      this.pointerObserver = null;
    }
    this.gizmo.dispose();
    this.anchor.dispose();
  }

  get selection(): string | null {
    return this.selectedId;
  }

  setPlaceType(type: CatalogTypeId | null): void {
    this.placeType = type;
    this.placeTool = null;
    if (type) {
      this.clearSelection();
    }
  }

  getPlaceType(): CatalogTypeId | null {
    return this.placeType;
  }

  setPlaceTool(tool: PlaceTool): void {
    this.placeTool = tool;
    this.placeType = null;
    if (tool) {
      this.clearSelection();
    }
  }

  getPlaceTool(): PlaceTool {
    return this.placeTool;
  }

  select(id: string): void {
    const pos = this.doc.entityWorldPos(id);
    if (!pos) {
      this.clearSelection();
      return;
    }
    this.selectedId = id;
    this.anchor.position.set(pos.x, 0.3, pos.z);
    this.anchor.isVisible = true;
    this.gizmo.attachToMesh(this.anchor);
    this.cb.onSelectionChange(id);
  }

  clearSelection(): void {
    this.selectedId = null;
    this.anchor.isVisible = false;
    this.gizmo.attachToMesh(null);
    this.cb.onSelectionChange(null);
  }

  private pickCell(): { gx: number; gz: number } | null {
    const pick = this.sceneRef.pick(
      this.sceneRef.pointerX,
      this.sceneRef.pointerY,
    );
    if (!pick?.hit || !pick.pickedPoint) return null;
    return this.doc.worldToGrid(pick.pickedPoint.x, pick.pickedPoint.z);
  }

  private beginRoadStroke(): void {
    this.roadStroke = true;
    this.camera.detachControl();
    this.doc.openUndoFrame();
    const cell = this.pickCell();
    if (cell) {
      this.placeRoadAuto(cell.gx, cell.gz);
      this.lastStrokeCell = cell;
      this.cb.onDocumentChange();
    }
  }

  private endRoadStroke(): void {
    this.roadStroke = false;
    this.lastStrokeCell = null;
    this.camera.attachControl(true, false, true);
    this.doc.closeUndoFrame();
    this.cb.onDocumentChange();
  }

  /** World connections of the road at a cell (null if not a road). */
  private roadConnectionsAt(gx: number, gz: number): Connections | null {
    const road = this.doc.getRoadAt(gx, gz);
    if (!road) return null;
    const local = getCatalogEntry(road.type).connections;
    if (!local) return null;
    return rotateConnections(local, road.rotY);
  }

  /**
   * Interfaces a cell should have, given the roads around it.
   * Strict reciprocity: connect toward a neighbor only when that neighbor's
   * road interface points back at this cell.
   */
  private maskForCell(gx: number, gz: number): Connections {
    const n = this.roadConnectionsAt(gx, gz - 1);
    const e = this.roadConnectionsAt(gx + 1, gz);
    const s = this.roadConnectionsAt(gx, gz + 1);
    const w = this.roadConnectionsAt(gx - 1, gz);
    return {
      n: !!(n?.s),
      e: !!(e?.w),
      s: !!(s?.n),
      w: !!(w?.e),
    };
  }

  /** Ensure a cell holds the road type/rotY its mask demands. */
  private placeRoadAuto(gx: number, gz: number): void {
    const picked = pickRoadType(this.maskForCell(gx, gz));
    const existing = this.doc.getRoadAt(gx, gz);
    if (!picked) {
      // Isolated seed: a plain end pointing north; retiled as the stroke grows.
      if (!existing) {
        this.doc.addEntity("road_end", gx, gz, 0);
      }
    } else if (!existing) {
      this.doc.addEntity(picked.type, gx, gz, picked.rotY);
    } else if (
      existing.type !== picked.type ||
      existing.rotY !== picked.rotY
    ) {
      this.doc.changeType(existing.id, picked.type, picked.rotY);
    }
    // Neighbors adapt so interfaces reciprocate.
    for (const [dx, dz] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const) {
      this.retileCell(gx + dx, gz + dz);
    }
  }

  /** Re-retile an existing road cell (skip cells without roads / no change). */
  private retileCell(gx: number, gz: number): void {
    const existing = this.doc.getRoadAt(gx, gz);
    if (!existing) return;
    const picked = pickRoadType(this.maskForCell(gx, gz));
    if (
      picked &&
      (existing.type !== picked.type || existing.rotY !== picked.rotY)
    ) {
      this.doc.changeType(existing.id, picked.type, picked.rotY);
    }
  }

  private commitAnchorToGrid(): void {
    if (!this.selectedId) return;
    const { gx, gz } = this.doc.worldToGrid(
      this.anchor.position.x,
      this.anchor.position.z,
    );
    this.doc.setGridPosition(this.selectedId, gx, gz);
    const pos = this.doc.entityWorldPos(this.selectedId);
    if (pos) {
      this.anchor.position.set(pos.x, 0.3, pos.z);
    }
    this.cb.onDocumentChange();
  }

  private onKeyDown = (ev: KeyboardEvent): void => {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      if (this.doc.undo()) {
        this.clearSelection();
        this.cb.onDocumentChange();
      }
      return;
    }
    if (
      ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y") ||
      ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === "z")
    ) {
      ev.preventDefault();
      if (this.doc.redo()) {
        this.clearSelection();
        this.cb.onDocumentChange();
      }
      return;
    }

    if (ev.key === "Escape") {
      this.placeType = null;
      this.placeTool = null;
      this.clearSelection();
      this.cb.onDocumentChange();
      return;
    }

    if (!this.selectedId) return;

    if (ev.key === "Delete" || ev.key === "Backspace") {
      ev.preventDefault();
      const id = this.selectedId;
      this.clearSelection();
      this.doc.removeEntity(id);
      this.cb.onDocumentChange();
      return;
    }

    if (ev.key === "r" || ev.key === "R") {
      this.doc.rotateCW(this.selectedId);
      this.cb.onDocumentChange();
    }
  };
}
