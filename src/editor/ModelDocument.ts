import type { ModelDef, ModelPart } from "../core/models/types";

/**
 * Lightweight in-memory ModelDef document for the model editor. Same
 * philosophy as SceneDocument: the JSON is the source of truth, meshes are
 * disposable previews, mutations are undoable JSON snapshots (cap 100).
 * No Babylon coupling — the app layer rebuilds meshes on change.
 */
const UNDO_LIMIT = 100;

let partSeq = 0;
export function newPartId(kind: string): string {
  partSeq += 1;
  return `${kind}_${Date.now().toString(36)}_${partSeq}`;
}

export class ModelDocument {
  private model: ModelDef;
  /** Preview-only parameter overrides (sliders) — not part of the recipe. */
  preview: Record<string, number | boolean | string> = {};
  selection: string | null = null;
  onChange?: () => void;
  private undoStack: string[] = [];
  private redoStack: string[] = [];

  constructor(initial?: ModelDef) {
    this.model = initial ?? ModelDocument.blank();
  }

  static blank(): ModelDef {
    return {
      schema: 1,
      id: `model_${Date.now().toString(36)}`,
      title: "未命名模型",
      layer: "base",
      category: "custom",
      params: [],
      parts: [],
    };
  }

  get def(): ModelDef {
    return this.model;
  }

  get partCount(): number {
    return this.model.parts.length;
  }

  selectedPart(): ModelPart | undefined {
    return this.selection
      ? this.model.parts.find((p) => p.id === this.selection)
      : undefined;
  }

  load(def: ModelDef): void {
    this.pushUndo();
    this.model = structuredClone(def);
    this.selection = null;
    this.preview = {};
    this.onChange?.();
  }

  reset(): void {
    this.load(ModelDocument.blank());
  }

  toDef(): ModelDef {
    return structuredClone(this.model);
  }

  // --- Mutations (each: snapshot → mutate → notify) ----------------------

  private pushUndo(): void {
    this.undoStack.push(JSON.stringify(this.model));
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  private mutate(fn: (model: ModelDef) => void): void {
    this.pushUndo();
    fn(this.model);
    this.onChange?.();
  }

  addPart(part: ModelPart): void {
    // Selection must be set BEFORE mutate(): onChange rebuilds meshes and
    // refreshes the UI/gizmo, which read this.selection.
    this.selection = part.id;
    this.mutate((m) => {
      m.parts.push(part);
    });
  }

  removePart(id: string): void {
    this.mutate((m) => {
      m.parts = m.parts.filter((p) => p.id !== id);
    });
    if (this.selection === id) this.selection = null;
  }

  duplicatePart(id: string): void {
    const src = this.model.parts.find((p) => p.id === id);
    if (!src) return;
    partSeq += 1;
    const copy = structuredClone(src) as ModelPart;
    copy.id = `${src.id}_c${partSeq}`;
    copy.pos = [copy.pos[0] + 1, copy.pos[1], copy.pos[2]];
    this.addPart(copy);
  }

  replacePart(next: ModelPart): void {
    this.mutate((m) => {
      const idx = m.parts.findIndex((p) => p.id === next.id);
      if (idx >= 0) m.parts[idx] = next;
    });
  }

  setPartPos(id: string, pos: [number, number, number]): void {
    const part = this.model.parts.find((p) => p.id === id);
    if (!part) return;
    if (part.pos[0] === pos[0] && part.pos[1] === pos[1] && part.pos[2] === pos[2]) return;
    this.mutate((m) => {
      const p = m.parts.find((x) => x.id === id);
      if (p) p.pos = pos;
    });
  }

  setPartRot(id: string, rot: [number, number, number]): void {
    const part = this.model.parts.find((p) => p.id === id);
    if (!part) return;
    this.mutate((m) => {
      const p = m.parts.find((x) => x.id === id);
      if (p) p.rot = rot;
    });
  }

  setMeta(patch: { id?: string; title?: string; layer?: ModelDef["layer"]; category?: ModelDef["category"] }): void {
    this.mutate((m) => {
      if (patch.id !== undefined) m.id = patch.id;
      if (patch.title !== undefined) m.title = patch.title;
      if (patch.layer !== undefined) m.layer = patch.layer;
      if (patch.category !== undefined) m.category = patch.category;
    });
  }

  setParams(params: ModelDef["params"]): void {
    this.mutate((m) => {
      if (params === undefined) {
        delete m.params;
      } else {
        m.params = params;
      }
    });
    // Defaults may have changed — reset preview to declared defaults.
    this.preview = {};
    for (const p of this.model.params ?? []) this.preview[p.key] = p.default;
    this.onChange?.();
  }

  setPreviewValue(key: string, value: number | boolean | string): void {
    this.preview[key] = value;
    this.onChange?.();
  }

  // --- Undo / redo -------------------------------------------------------

  undo(): boolean {
    const snap = this.undoStack.pop();
    if (snap === undefined) return false;
    this.redoStack.push(JSON.stringify(this.model));
    this.model = JSON.parse(snap) as ModelDef;
    if (this.selection && !this.model.parts.some((p) => p.id === this.selection)) {
      this.selection = null;
    }
    this.onChange?.();
    return true;
  }

  redo(): boolean {
    const snap = this.redoStack.pop();
    if (snap === undefined) return false;
    this.undoStack.push(JSON.stringify(this.model));
    this.model = JSON.parse(snap) as ModelDef;
    this.onChange?.();
    return true;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
}
