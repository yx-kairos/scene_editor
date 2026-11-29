import "../engine/sideEffects";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { Scene } from "@babylonjs/core/scene";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { GizmoManager } from "@babylonjs/core/Gizmos/gizmoManager";
import { createEngine } from "../engine/createEngine";
import { createEditorScene } from "../engine/createScene";
import { flatColorMat } from "../core/factory/materials";
import { evaluateModelDef, type EvaluatedPart } from "../core/models/evaluate";
import { safeParseModelDef } from "../core/models/schema";
import type { ModelDef, ModelPart } from "../core/models/types";
import { fetchModelRow, isModelsApiConfigured, saveModelRow } from "../core/net/modelsApi";
import { ModelDocument, newPartId } from "../editor/ModelDocument";
import { mountModelUI, type ModelUI } from "../editor/modelUi";

/**
 * Model editor (model.html): author parametric ModelDef recipes from
 * primitives. JSON is the source of truth; every part mesh is a disposable
 * preview rebuilt from evaluateModelDef(doc.preview) after each change.
 * Free transform (no 16 m grid): position snaps to 0.25 m, rotation to 5°.
 */

const POS_SNAP = 0.25;
const ROT_SNAP_DEG = 5;
const PRESET_COLORS = [
  "#c85a3a", "#e8a33d", "#e5d9b8", "#8faf7e",
  "#5f7f93", "#4a5560", "#b8b2a7", "#7c5cbf",
] as const;

const snap = (v: number, step: number): number => Math.round(v / step) * step;
const snapPos = (v: number): number => snap(v, POS_SNAP);
const snapRotDeg = (v: number): number => snap((v * 180) / Math.PI, ROT_SNAP_DEG);

function defaultPart(kind: ModelPart["kind"], colorIndex: number): ModelPart {
  const color = PRESET_COLORS[colorIndex % PRESET_COLORS.length] as string;
  const id = newPartId(kind);
  switch (kind) {
    case "box":
      return { id, kind, pos: [0, 1, 0], rot: [0, 0, 0], size: [2, 2, 2], color };
    case "cylinder":
      return { id, kind, pos: [0, 1.5, 0], rot: [0, 0, 0], diameter: 2, height: 3, tess: 12, color };
    case "cone":
      return { id, kind, pos: [0, 1, 0], rot: [0, 0, 0], diameter: 2, height: 2, tess: 12, color };
    case "sphere":
      return { id, kind, pos: [0, 1, 0], rot: [0, 0, 0], diameter: 2, color };
    case "extrude":
      return { id, kind, pos: [0, 0.5, 0], rot: [0, 0, 0], profile: [[-1, -1], [1, -1], [1, 1], [-1, 1]], depth: 1, color };
  }
}

/** Builds preview meshes for the current ModelDef + preview params. */
class ModelHost {
  readonly gizmo: GizmoManager;
  /** partId → preview mesh (rebuilt wholesale on any change). */
  private meshes = new Map<string, AbstractMesh>();
  private colorIndex = 0;
  private pointerDown: { x: number; y: number; dragging: boolean } | null = null;
  private keyHandler: (e: KeyboardEvent) => void;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly doc: ModelDocument;
  private readonly cb: { onSelectionChange: () => void };

  constructor(
    scene: Scene,
    camera: ArcRotateCamera,
    doc: ModelDocument,
    cb: { onSelectionChange: () => void },
  ) {
    this.scene = scene;
    this.camera = camera;
    this.doc = doc;
    this.cb = cb;
    this.gizmo = new GizmoManager(scene);
    this.gizmo.positionGizmoEnabled = true;
    this.gizmo.rotationGizmoEnabled = true;
    this.gizmo.scaleGizmoEnabled = false;
    this.gizmo.usePointerToAttachGizmos = false;

    scene.onPointerObservable.add((pi) => {
      switch (pi.type) {
        case 1: { // POINTERDOWN
          this.pointerDown = { x: scene.pointerX, y: scene.pointerY, dragging: false };
          break;
        }
        case 2: { // POINTERMOVE
          if (this.pointerDown) {
            const dx = scene.pointerX - this.pointerDown.x;
            const dy = scene.pointerY - this.pointerDown.y;
            if (dx * dx + dy * dy > 16) this.pointerDown.dragging = true;
          }
          break;
        }
        case 3: { // POINTERUP
          const down = this.pointerDown;
          this.pointerDown = null;
          if (!down || down.dragging) return; // camera orbit/pan, not a click
          const pick = scene.pick(scene.pointerX, scene.pointerY, (m) => m.isPickable);
          const partId = this.partIdFromMesh(pick?.pickedMesh);
          doc.selection = partId;
          this.refreshGizmo();
          this.cb.onSelectionChange();
          break;
        }
      }
    });

    // Gizmo drag: detach camera while dragging, commit on release.
    this.gizmo.gizmos.positionGizmo?.onDragStartObservable.add(() => {
      this.camera.detachControl();
    });
    this.gizmo.gizmos.positionGizmo?.onDragEndObservable.add(() => this.commitGizmoEdit());
    this.gizmo.gizmos.rotationGizmo?.onDragStartObservable.add(() => {
      this.camera.detachControl();
    });
    this.gizmo.gizmos.rotationGizmo?.onDragEndObservable.add(() => this.commitGizmoEdit());

    this.keyHandler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        doc.undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
        e.preventDefault();
        doc.redo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (doc.selection) doc.removePart(doc.selection);
      } else if (e.key === "Escape") {
        doc.selection = null;
        this.refreshGizmo();
        this.cb.onSelectionChange();
      }
    };
    window.addEventListener("keydown", this.keyHandler);

    doc.onChange = () => this.rebuild();
    this.rebuild();
  }

  dispose(): void {
    window.removeEventListener("keydown", this.keyHandler);
    this.gizmo.dispose();
  }

  private partIdFromMesh(mesh: AbstractMesh | null | undefined): string | null {
    let cur: AbstractMesh | null = mesh ?? null;
    while (cur) {
      const meta = cur.metadata as { partId?: string } | null;
      if (meta?.partId) return meta.partId;
      cur = cur.parent as AbstractMesh | null;
    }
    return null;
  }

  private refreshGizmo(): void {
    const id = this.doc.selection;
    const mesh = id ? this.meshes.get(id) : undefined;
    if (mesh) {
      this.gizmo.attachToMesh(mesh as Mesh);
    } else {
      this.gizmo.attachToMesh(null);
    }
  }

  private commitGizmoEdit(): void {
    this.camera.attachControl();
    const id = this.doc.selection;
    const mesh = id ? this.meshes.get(id) : undefined;
    if (!id || !mesh) return;
    // Extrude meshes carry a built-in Rx(-90°) (profile plane → ground);
    // strip it back out before storing the author-facing rotation.
    const part = this.doc.selectedPart();
    const baseX = part?.kind === "extrude" ? -Math.PI / 2 : 0;
    const pos: [number, number, number] = [
      snapPos(mesh.position.x),
      snapPos(mesh.position.y),
      snapPos(mesh.position.z),
    ];
    const rot: [number, number, number] = [
      snapRotDeg(mesh.rotation.x - baseX),
      snapRotDeg(mesh.rotation.y),
      snapRotDeg(mesh.rotation.z),
    ];
    // Read everything first, then apply — setPartPos triggers a rebuild that
    // disposes the preview mesh this gizmo was attached to.
    this.doc.setPartPos(id, pos);
    this.doc.setPartRot(id, rot);
  }

  /** Dispose every preview mesh and rebuild from the evaluated model. */
  private rebuild(): void {
    for (const mesh of this.meshes.values()) {
      mesh.dispose(false, false);
    }
    this.meshes.clear();
    const def = this.doc.toDef();
    const parts = evaluateModelDef(def, this.doc.preview);
    parts.forEach((part, i) => {
      const mesh = this.buildPartMesh(def.id, i, part);
      this.meshes.set(part.id, mesh);
    });
    this.refreshGizmo();
    this.cb.onSelectionChange();
  }

  /** Authoring-space twin of composite.ts (center-anchored, meters). */
  private buildPartMesh(modelId: string, index: number, part: EvaluatedPart): AbstractMesh {
    const name = `${modelId}_p${index}_${part.id}`;
    let mesh: AbstractMesh;
    switch (part.kind) {
      case "box": {
        const [w, h, d] = part.size;
        mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
        break;
      }
      case "cylinder":
        mesh = MeshBuilder.CreateCylinder(
          name,
          { diameter: part.diameter, diameterTop: part.diameterTop, height: part.height, tessellation: part.tess },
          this.scene,
        );
        break;
      case "cone":
        mesh = MeshBuilder.CreateCylinder(
          name,
          { diameter: part.diameter, diameterTop: 0, height: part.height, tessellation: part.tess },
          this.scene,
        );
        break;
      case "sphere":
        mesh = MeshBuilder.CreateSphere(name, { diameter: part.diameter, segments: 10 }, this.scene);
        break;
      case "extrude": {
        const shape = part.profile.map(([px, pz]) => new Vector3(px, -pz, 0));
        mesh = MeshBuilder.ExtrudeShape(
          name,
          { shape, path: [new Vector3(0, 0, 0), new Vector3(0, 0, part.depth)], cap: Mesh.CAP_ALL },
          this.scene,
        );
        break;
      }
    }
    if (part.kind === "extrude") {
      mesh.rotation.x = -Math.PI / 2 + (part.rot[0] * Math.PI) / 180;
      mesh.rotation.y = (part.rot[1] * Math.PI) / 180;
      mesh.rotation.z = (part.rot[2] * Math.PI) / 180;
      mesh.position.set(part.pos[0], part.pos[1] - part.depth / 2, part.pos[2]);
    } else {
      mesh.rotation.set((part.rot[0] * Math.PI) / 180, (part.rot[1] * Math.PI) / 180, (part.rot[2] * Math.PI) / 180);
      mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
    }
    mesh.material = flatColorMat(this.scene, part.color);
    mesh.isPickable = true;
    mesh.metadata = { partId: part.id };
    return mesh;
  }

  /** Add a primitive at a free spot near the origin, auto-select it. */
  addPrimitive(kind: ModelPart["kind"]): void {
    const n = this.doc.partCount;
    const part = defaultPart(kind, this.colorIndex++);
    // Spread successive primitives so they don't overlap dead-center.
    part.pos = [snapPos(part.pos[0] + (n % 4) * 3 - 4.5), part.pos[1], snapPos(part.pos[2] + Math.floor(n / 4) * 3 - 4.5)];
    this.doc.addPart(part);
  }
}

function setHud(html: string): void {
  const el = document.getElementById("hud");
  if (el) el.innerHTML = html;
}

export function startModelEditorApp(canvas: HTMLCanvasElement, urlModelId: string | null): void {
  const engine = createEngine(canvas);
  const { scene, camera } = createEditorScene(engine, { helpers: false });

  // Model-scale reference helpers: 1 m wireframe grid + 16 m footprint ghost.
  const wire = MeshBuilder.CreateGround("__model_wire", { width: 40, height: 40, subdivisions: 40 }, scene);
  wire.position.y = -0.015;
  const wireMat = flatColorMat(scene, "#2a3038");
  wireMat.wireframe = true;
  wireMat.specularColor.copyFromFloats(0, 0, 0);
  wire.material = wireMat;
  wire.isPickable = false;
  const foot = MeshBuilder.CreateBox("__model_footprint", { width: 16, height: 0.06, depth: 16 }, scene);
  foot.position.y = 0.03;
  const footMat = flatColorMat(scene, "#4da3ff");
  footMat.alpha = 0.18;
  footMat.transparencyMode = 2;
  foot.material = footMat;
  foot.isPickable = false;

  camera.setTarget(new Vector3(0, 3, 0));
  camera.radius = 40;
  camera.beta = Math.PI / 3;
  camera.upperRadiusLimit = 150;
  camera.lowerRadiusLimit = 4;
  camera.wheelPrecision = 40;
  camera.panningSensibility = 20;

  const doc = new ModelDocument();
  let ui: ModelUI | null = null;
  const host = new ModelHost(scene, camera, doc, {
    onSelectionChange: () => ui?.refresh(),
  });

  const actions = {
    addPrimitive: (kind: ModelPart["kind"]) => host.addPrimitive(kind),
    save: async () => {
      const def = doc.toDef();
      if (!isModelsApiConfigured()) {
        ui?.setStatus("云端未配置 — 只能导出 JSON 本地保存");
        return;
      }
      try {
        await saveModelRow({ id: def.id, title: def.title, category: def.category, data: def });
        ui?.setStatus(`已保存到模型库: ${def.id}`);
      } catch (err) {
        ui?.setStatus(`保存失败: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };
  const app = document.getElementById("app");
  if (app) {
    ui = mountModelUI(app, doc, actions);
  }

  engine.runRenderLoop(() => {
    scene.render();
  });

  if (!urlModelId) {
    setHud("<strong>模型编辑器</strong><br/>原语拼装 → 绑参数 → 存云端库 → 地图摆放");
  }

  // Cloud load: ?modelId=… ; graceful offline → blank new model.
  if (urlModelId && isModelsApiConfigured()) {
    setHud("<strong>模型编辑器</strong><br/>云端加载中…");
    fetchModelRow(urlModelId)
      .then((row) => {
        if (!row) {
          setHud(`<strong>模型库中不存在</strong><br/>${urlModelId} — 已新建空白模型`);
          return;
        }
        const parsed = safeParseModelDef(row.data);
        if (!parsed.success) {
          setHud(`<strong>配方不合法</strong><br/>${parsed.error.issues.map((i) => i.message).join("; ")}`);
          return;
        }
        doc.load(parsed.data as unknown as ModelDef);
        setHud(`<strong>模型编辑器</strong><br/>${doc.def.title} · 来源: modelId=${urlModelId}`);
        ui?.refresh();
      })
      .catch((err: unknown) => {
        setHud(`<strong>云端加载失败</strong><br/>${err instanceof Error ? err.message : String(err)}`);
      });
  } else if (urlModelId) {
    setHud("<strong>模型编辑器</strong><br/>云未配置 — 新建空白模型");
  }
}
