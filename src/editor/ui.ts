import { listCatalog, getCatalogEntry, type CatalogEntry } from "../core/catalog/registry";
import type { ParamDef } from "../core/catalog/types";
import type { SceneDocument } from "../core/scene/Document";
import type { EntityParams } from "../core/scene/types";
import {
  fetchSceneRow,
  isScenesApiConfigured,
  saveSceneRow,
} from "../core/net/scenesApi";
import type { EditorHost } from "./EditorHost";

export type EditorUI = {
  root: HTMLElement;
  refresh: () => void;
  setStatus: (text: string) => void;
};

export function mountEditorUI(
  hostParent: HTMLElement,
  doc: SceneDocument,
  editor: EditorHost,
): EditorUI {
  const root = document.createElement("div");
  root.id = "editor-ui";
  root.innerHTML = `
    <div class="panel panel-left">
      <div class="panel-title">零件库</div>
      <div class="hint">✨智能道路:点选后拖动画线 · 普通零件:点类型→点地面 · 底层同格替换 · Esc 取消</div>
      <div id="palette" class="palette"></div>
    </div>
    <div class="panel panel-right">
      <div class="panel-title">当前</div>
      <div id="sel-info" class="sel-info">未选中</div>
      <div id="inspector" class="inspector"></div>
      <div class="row">
        <button type="button" id="btn-rot" disabled>旋转 90° (R)</button>
        <button type="button" id="btn-del" disabled>删除 (Del)</button>
      </div>
      <div class="row">
        <button type="button" id="btn-undo" disabled>撤销 (Ctrl+Z)</button>
        <button type="button" id="btn-redo" disabled>重做 (Ctrl+Y)</button>
      </div>
      <div class="panel-title" style="margin-top:14px">地图</div>
      <div class="row">
        <button type="button" id="btn-export">导出 JSON</button>
        <label class="file-btn">导入<input type="file" id="btn-import" accept="application/json,.json" /></label>
      </div>
      <div class="panel-title" style="margin-top:14px">云 (Supabase)</div>
      <div class="row">
        <input id="cloud-map-id" class="text-input" placeholder="mapId" />
        <button type="button" id="btn-cloud-load">加载</button>
      </div>
      <div class="row">
        <button type="button" id="btn-cloud-save">保存到云</button>
      </div>
      <div id="status" class="status"></div>
    </div>
  `;
  hostParent.appendChild(root);

  const palette = root.querySelector("#palette") as HTMLElement;
  const selInfo = root.querySelector("#sel-info") as HTMLElement;
  const inspector = root.querySelector("#inspector") as HTMLElement;
  const btnRot = root.querySelector("#btn-rot") as HTMLButtonElement;
  const btnDel = root.querySelector("#btn-del") as HTMLButtonElement;
  const btnUndo = root.querySelector("#btn-undo") as HTMLButtonElement;
  const btnRedo = root.querySelector("#btn-redo") as HTMLButtonElement;
  const btnExport = root.querySelector("#btn-export") as HTMLButtonElement;
  const btnImport = root.querySelector("#btn-import") as HTMLInputElement;
  const cloudMapId = root.querySelector("#cloud-map-id") as HTMLInputElement;
  const btnCloudLoad = root.querySelector("#btn-cloud-load") as HTMLButtonElement;
  const btnCloudSave = root.querySelector("#btn-cloud-save") as HTMLButtonElement;
  const status = root.querySelector("#status") as HTMLElement;

  const cloudConfigured = isScenesApiConfigured();
  if (!cloudConfigured) {
    cloudMapId.disabled = true;
    btnCloudLoad.disabled = true;
    btnCloudSave.disabled = true;
  }

  const byCategory = new Map<string, CatalogEntry[]>();
  for (const entry of listCatalog()) {
    const list = byCategory.get(entry.category) ?? [];
    list.push(entry);
    byCategory.set(entry.category, list);
  }

  const catOrder = ["road", "ground", "building", "prop", "logic"];
  for (const cat of catOrder) {
    const items = byCategory.get(cat);
    if (!items?.length) continue;
    const h = document.createElement("div");
    h.className = "cat";
    h.textContent = cat;
    palette.appendChild(h);
    // The smart road tool sits at the top of the ROAD category.
    if (cat === "road") {
      const toolBtn = document.createElement("button");
      toolBtn.type = "button";
      toolBtn.className = "pal-item pal-tool";
      toolBtn.dataset.tool = "road";
      toolBtn.textContent = "✨ 智能道路（画线）";
      toolBtn.title = "在地面按下拖动铺路，自动匹配直路/转角/T字/十字/尽端";
      toolBtn.addEventListener("click", () => {
        const active = editor.getPlaceTool() === "road" ? null : "road";
        editor.setPlaceTool(active);
        refresh();
      });
      palette.appendChild(toolBtn);
    }
    for (const entry of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pal-item";
      btn.dataset.type = entry.type;
      btn.textContent = entry.label;
      btn.title = entry.type;
      btn.addEventListener("click", () => {
        const t = entry.type;
        const active = editor.getPlaceType() === t ? null : t;
        editor.setPlaceType(active);
        refresh();
      });
      palette.appendChild(btn);
    }
  }

  btnRot.addEventListener("click", () => {
    const id = editor.selection;
    if (!id) return;
    doc.rotateCW(id);
    refresh();
  });

  btnDel.addEventListener("click", () => {
    const id = editor.selection;
    if (!id) return;
    editor.clearSelection();
    doc.removeEntityRetilingRoads(id);
    refresh();
  });

  btnUndo.addEventListener("click", () => {
    if (!doc.undo()) return;
    editor.clearSelection();
    refresh();
  });

  btnRedo.addEventListener("click", () => {
    if (!doc.redo()) return;
    editor.clearSelection();
    refresh();
  });

  btnExport.addEventListener("click", () => {
    const text = doc.exportPretty();
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${doc.json.id || "scene"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus("已导出 JSON");
  });

  btnImport.addEventListener("change", () => {
    const file = btnImport.files?.[0];
    btnImport.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result)) as unknown;
        doc.replaceFromJSON(raw);
        editor.clearSelection();
        setStatus(`已导入 ${doc.entityCount} 个实体`);
        refresh();
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "导入失败");
      }
    };
    reader.readAsText(file);
  });

  btnCloudLoad.addEventListener("click", () => {
    const mapId = cloudMapId.value.trim();
    if (!mapId) {
      setStatus("先填 mapId");
      return;
    }
    setStatus("云端加载中…");
    fetchSceneRow(mapId)
      .then((row) => {
        doc.replaceFromJSON(row.data);
        editor.clearSelection();
        setStatus(`已加载「${row.title}」(${doc.entityCount} 实体)`);
        refresh();
      })
      .catch((err: unknown) => {
        setStatus(err instanceof Error ? err.message : "云端加载失败");
      });
  });

  btnCloudSave.addEventListener("click", () => {
    setStatus("云端保存中…");
    saveSceneRow({ id: doc.json.id, title: doc.json.title, data: doc.json })
      .then(() => {
        setStatus(`已保存 mapId=${doc.json.id}`);
      })
      .catch((err: unknown) => {
        setStatus(err instanceof Error ? err.message : "云端保存失败");
      });
  });

  /** Build params controls from catalog whitelist (P3 Inspector). */
  function renderInspector(): void {
    inspector.innerHTML = "";
    const id = editor.selection;
    if (!id) return;
    const e = doc.getEntity(id);
    if (!e) return;
    const defs = getCatalogEntry(e.type).paramDefs ?? [];
    if (defs.length === 0) return;

    for (const def of defs) {
      const wrap = document.createElement("label");
      wrap.className = "insp-row";
      const name = document.createElement("span");
      name.textContent = def.label;
      wrap.appendChild(name);

      const current = (e.params as Record<string, unknown> | undefined)?.[
        def.key
      ] ?? def.default;
      let control: HTMLInputElement | HTMLSelectElement;
      if (def.type === "enum") {
        const select = document.createElement("select");
        for (const opt of def.options) {
          const o = document.createElement("option");
          o.value = opt;
          o.textContent = opt;
          select.appendChild(o);
        }
        select.value = typeof current === "string" ? current : def.default;
        control = select;
      } else if (def.type === "boolean") {
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = typeof current === "boolean" ? current : def.default;
        control = check;
      } else {
        const text = document.createElement("input");
        text.type = "text";
        text.maxLength = def.maxLength ?? 128;
        text.value = typeof current === "string" ? current : def.default;
        control = text;
      }
      control.addEventListener("change", () => {
        applyParam(def, control);
      });
      wrap.appendChild(control);
      inspector.appendChild(wrap);
    }
  }

  function applyParam(def: ParamDef, control: HTMLInputElement | HTMLSelectElement): void {
    const id = editor.selection;
    const e = id ? doc.getEntity(id) : undefined;
    if (!id || !e) return;
    let value: string | boolean;
    if (control instanceof HTMLInputElement && control.type === "checkbox") {
      value = control.checked;
    } else {
      value = control.value;
    }
    const merged = { ...(e.params ?? {}), [def.key]: value } as EntityParams;
    doc.setParams(id, merged);
    refresh();
  }

  let statusTimer: number | undefined;
  let transient: string | null = null;

  function defaultStatus(): string {
    return `${doc.json.title} · ${doc.entityCount} 实体${cloudConfigured ? "" : " · 云未配置"}`;
  }

  /** Transient message; survives refreshes for 4s, then reverts to default. */
  function setStatus(text: string): void {
    transient = text;
    status.textContent = text;
    window.clearTimeout(statusTimer);
    statusTimer = window.setTimeout(() => {
      transient = null;
      status.textContent = defaultStatus();
    }, 4000);
  }

  function refresh(): void {
    const id = editor.selection;
    const place = editor.getPlaceType();
    const tool = editor.getPlaceTool();

    for (const btn of palette.querySelectorAll(".pal-item")) {
      const el = btn as HTMLButtonElement;
      el.classList.toggle(
        "active",
        el.dataset.type === place || (el.dataset.tool === "road" && tool === "road"),
      );
    }

    if (!id) {
      selInfo.textContent = tool
        ? "道路画线：在地面按下拖动"
        : place
          ? `放置模式：${place}（点地面）`
          : "未选中";
      btnRot.disabled = true;
      btnDel.disabled = true;
    } else {
      const e = doc.getEntity(id);
      selInfo.textContent = e
        ? `${e.type}\nid=${e.id}\ngrid=(${e.gx}, ${e.gz}) rotY=${e.rotY}`
        : id;
      btnRot.disabled = false;
      btnDel.disabled = false;
    }
    btnUndo.disabled = !doc.canUndo;
    btnRedo.disabled = !doc.canRedo;

    renderInspector();
    // A pending transient keeps its message until its revert timer fires.
    if (transient === null) {
      status.textContent = defaultStatus();
    }
  }

  refresh();
  return { root, refresh, setStatus };
}
