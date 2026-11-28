import { GizmoManager } from "@babylonjs/core/Gizmos/gizmoManager";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { SceneDocument } from "../core/scene/Document";
import type { CatalogTypeId } from "../core/scene/types";

export type EditorHostCallbacks = {
  onSelectionChange: (entityId: string | null) => void;
  onDocumentChange: () => void;
};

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
 */
export class EditorHost {
  private readonly doc: SceneDocument;
  private readonly camera: ArcRotateCamera;
  private readonly cb: EditorHostCallbacks;
  private readonly gizmo: GizmoManager;
  private readonly anchor: AbstractMesh;
  private selectedId: string | null = null;
  private placeType: CatalogTypeId | null = null;
  private dragging = false;
  private pointerDownX = 0;
  private pointerDownY = 0;

  constructor(
    scene: Scene,
    camera: ArcRotateCamera,
    doc: SceneDocument,
    cb: EditorHostCallbacks,
  ) {
    this.camera = camera;
    this.doc = doc;
    this.cb = cb;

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

    scene.onPointerObservable.add((info) => {
      if (info.type === PointerEventTypes.POINTERDOWN) {
        this.pointerDownX = scene.pointerX;
        this.pointerDownY = scene.pointerY;
        return;
      }

      if (info.type !== PointerEventTypes.POINTERUP) return;
      if (this.dragging) return;

      // Ignore camera drag (pan/orbit)
      const dx = scene.pointerX - this.pointerDownX;
      const dy = scene.pointerY - this.pointerDownY;
      if (dx * dx + dy * dy > 16) return;

      const pick = scene.pick(scene.pointerX, scene.pointerY);
      if (!pick?.hit || !pick.pickedPoint) {
        if (!this.placeType) this.clearSelection();
        return;
      }

      // Place mode: any hit with a point (ground or entity surface)
      if (this.placeType) {
        const { gx, gz } = this.doc.worldToGrid(
          pick.pickedPoint.x,
          pick.pickedPoint.z,
        );
        const created = this.doc.addEntity(this.placeType, gx, gz, 0);
        this.placeType = null;
        this.select(created.id);
        this.cb.onDocumentChange();
        return;
      }

      const mesh = pick.pickedMesh;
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
    this.gizmo.dispose();
    this.anchor.dispose();
  }

  get selection(): string | null {
    return this.selectedId;
  }

  setPlaceType(type: CatalogTypeId | null): void {
    this.placeType = type;
    if (type) {
      this.clearSelection();
    }
  }

  getPlaceType(): CatalogTypeId | null {
    return this.placeType;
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

    if (ev.key === "Escape") {
      this.placeType = null;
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
