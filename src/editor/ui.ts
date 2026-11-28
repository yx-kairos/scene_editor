import { listCatalog } from "../core/catalog/registry";
import type { CatalogTypeId } from "../core/scene/types";
import type { SceneDocument } from "../core/scene/Document";
import type { EditorHost } from "./EditorHost";

export type EditorUI = {
  root: HTMLElement;
  refresh: () => void;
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
      <div class="hint">点类型 → 再点地面放置 · Esc 取消</div>
      <div id="palette" class="palette"></div>
    </div>
    <div class="panel panel-right">
      <div class="panel-title">当前</div>
      <div id="sel-info" class="sel-info">未选中</div>
      <div class="row">
        <button type="button" id="btn-rot" disabled>旋转 90° (R)</button>
        <button type="button" id="btn-del" disabled>删除</button>
      </div>
      <div class="panel-title" style="margin-top:14px">地图</div>
      <div class="row">
        <button type="button" id="btn-export">导出 JSON</button>
        <label class="file-btn">导入<input type="file" id="btn-import" accept="application/json,.json" /></label>
      </div>
      <div id="status" class="status"></div>
    </div>
  `;
  hostParent.appendChild(root);

  const palette = root.querySelector("#palette") as HTMLElement;
  const selInfo = root.querySelector("#sel-info") as HTMLElement;
  const btnRot = root.querySelector("#btn-rot") as HTMLButtonElement;
  const btnDel = root.querySelector("#btn-del") as HTMLButtonElement;
  const btnExport = root.querySelector("#btn-export") as HTMLButtonElement;
  const btnImport = root.querySelector("#btn-import") as HTMLInputElement;
  const status = root.querySelector("#status") as HTMLElement;

  const byCategory = new Map<string, ReturnType<typeof listCatalog>>();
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
    for (const entry of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pal-item";
      btn.dataset.type = entry.type;
      btn.textContent = entry.label;
      btn.title = entry.type;
      btn.addEventListener("click", () => {
        const t = entry.type as CatalogTypeId;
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
    doc.removeEntity(id);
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
    status.textContent = "已导出 JSON";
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
        status.textContent = `已导入 ${doc.entityCount} 个实体`;
        refresh();
      } catch (err) {
        status.textContent =
          err instanceof Error ? err.message : "导入失败";
      }
    };
    reader.readAsText(file);
  });

  function refresh(): void {
    const id = editor.selection;
    const place = editor.getPlaceType();

    for (const btn of palette.querySelectorAll(".pal-item")) {
      const el = btn as HTMLButtonElement;
      el.classList.toggle("active", el.dataset.type === place);
    }

    if (!id) {
      selInfo.textContent = place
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

    status.textContent = `${doc.json.title} · ${doc.entityCount} 实体`;
  }

  refresh();
  return { root, refresh };
}
