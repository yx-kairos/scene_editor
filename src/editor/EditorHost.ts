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

/**
 * Thin editor layer: pick → gizmo on invisible anchor → snap write-back to SceneDocument.
 */
export class EditorHost {
  private readonly scene: Scene;
  private readonly doc: SceneDocument;
  private readonly camera: ArcRotateCamera;
  private readonly cb: EditorHostCallbacks;
  private readonly gizmo: GizmoManager;
  private readonly anchor: AbstractMesh;
  private selectedId: string | null = null;
  private placeType: CatalogTypeId | null = null;
  private dragging = false;

  constructor(
    scene: Scene,
    camera: ArcRotateCamera,
    doc: SceneDocument,
    cb: EditorHostCallbacks,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.doc = doc;
    this.cb = cb;

    this.gizmo = new GizmoManager(scene);
    this.gizmo.positionGizmoEnabled = true;
    this.gizmo.rotationGizmoEnabled = false;
    this.gizmo.scaleGizmoEnabled = false;
    this.gizmo.boundingBoxGizmoEnabled = false;
    this.gizmo.usePointerToAttachGizmos = false;

    this.anchor = MeshBuilder.CreateBox("__edit_anchor", { size: 0.4 }, scene);
    const mat = new StandardMaterial("__edit_anchor_mat", scene);
    mat.diffuseColor = new Color3(0.2, 0.7, 1);
    mat.alpha = 0.35;
    this.anchor.material = mat;
    this.anchor.isVisible = false;
    this.anchor.isPickable = false;

    const posGizmo = this.gizmo.gizmos.positionGizmo;
    if (posGizmo) {
      posGizmo.onDragStartObservable.add(() => {
        this.dragging = true;
        this.camera.detachControl();
      });
      posGizmo.onDragEndObservable.add(() => {
        this.dragging = false;
        this.camera.attachControl(true);
        this.commitAnchorToGrid();
      });
    }

    scene.onPointerObservable.add((info) => {
      if (info.type !== PointerEventTypes.POINTERPICK) return;
      if (this.dragging) return;
      const mesh = info.pickInfo?.pickedMesh;
      if (!mesh) {
        this.clearSelection();
        return;
      }
      if (mesh.name.startsWith("__") || mesh.name === "helper_grid") return;

      if (this.placeType) {
        const hit = info.pickInfo?.pickedPoint;
        if (hit) {
          const { gx, gz } = this.doc.worldToGrid(hit.x, hit.z);
          const created = this.doc.addEntity(this.placeType, gx, gz, 0);
          this.placeType = null;
          this.select(created.id);
          this.cb.onDocumentChange();
        }
        return;
      }

      const meta = mesh.metadata as { entityId?: string } | null;
      const id = meta?.entityId;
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
    this.anchor.position.set(pos.x, 0.2, pos.z);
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
      this.anchor.position.set(pos.x, 0.2, pos.z);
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
