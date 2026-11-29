import type { ModelDef, ModelParamDef, ModelPart, NumOrBinding } from "../core/models/types";
import { fetchModelRow, isModelsApiConfigured, listModelRows } from "../core/net/modelsApi";
import { safeParseModelDef } from "../core/models/schema";
import type { ModelDocument } from "./ModelDocument";

/**
 * DOM panels for the model editor (model.html). Same plain-DOM approach as
 * editor/ui.ts: one innerHTML template, typed element refs, refresh() as
 * the single re-render entry. Styling lives in model.html's style block.
 */

export type ModelUIActions = {
  addPrimitive(kind: ModelPart["kind"]): void;
  save(): void | Promise<void>;
};

export type ModelUI = {
  root: HTMLElement;
  refresh(): void;
  setStatus(msg: string): void;
};

const PRESET_COLORS = ["#c85a3a", "#e8a33d", "#e5d9b8", "#8faf7e", "#5f7f93", "#4a5560", "#b8b2a7", "#7c5cbf"];

function getNumericField(part: ModelPart, path: string): NumOrBinding | undefined {
  const segs = path.split(".");
  let cur: unknown = part;
  for (const seg of segs) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return typeof cur === "number" || (typeof cur === "object" && cur !== null) ? (cur as NumOrBinding) : undefined;
}

function setNumericField(part: ModelPart, path: string, value: NumOrBinding | undefined): void {
  const segs = path.split(".");
  let cur: Record<string, unknown> = part as unknown as Record<string, unknown>;
  for (let i = 0; i < segs.length - 1; i++) {
    const seg = segs[i] as string;
    const next = cur[seg];
    if (next === null || typeof next !== "object") {
      // Missing intermediate (e.g. rot on an imported part): create a zero
      // tuple for numeric indexes, a plain object otherwise.
      cur[seg] = /^\d+$/.test(segs[i + 1] as string) ? [0, 0, 0] : {};
    }
    cur = cur[seg] as Record<string, unknown>;
  }
  const last = segs[segs.length - 1] as string;
  if (value === undefined) {
    delete cur[last];
  } else {
    cur[last] = value;
  }
}

function resolveBindingValue(
  doc: ModelDocument,
  binding: Exclude<NumOrBinding, number>,
): number {
  const p = doc.def.params?.find((d) => d.key === binding.param);
  const raw = doc.preview[binding.param];
  const base = typeof raw === "number" ? raw : p?.type === "number" ? p.default : 0;
  return base * (binding.mult ?? 1) + (binding.add ?? 0);
}

export function mountModelUI(
  parent: HTMLElement,
  doc: ModelDocument,
  actions: ModelUIActions,
): ModelUI {
  const root = document.createElement("div");
  root.id = "model-ui";
  root.innerHTML = `
    <div class="panel panel-left">
      <div class="cat">模型信息</div>
      <label class="insp-row"><span>id</span><input id="m-id" maxlength="64" /></label>
      <label class="insp-row"><span>标题</span><input id="m-title" maxlength="120" /></label>
      <label class="insp-row"><span>图层</span><select id="m-layer"><option value="base">base（占格）</option><option value="overlay">overlay（叠加）</option></select></label>
      <label class="insp-row"><span>分类</span><select id="m-category"><option value="building">building</option><option value="prop">prop</option><option value="nature">nature</option><option value="custom">custom</option></select></label>
      <div class="cat">原语库</div>
      <div class="pal-grid">
        <button class="pal-item" data-add="box">盒</button>
        <button class="pal-item" data-add="cylinder">圆柱</button>
        <button class="pal-item" data-add="cone">圆锥</button>
        <button class="pal-item" data-add="sphere">球</button>
        <button class="pal-item" data-add="extrude">拉伸</button>
      </div>
      <div class="cat">部件 <span id="part-count"></span></div>
      <div id="parts-list"></div>
      <div class="cat">参数（摆放时可逐实例覆盖）</div>
      <div id="params-list"></div>
      <details id="param-form">
        <summary>＋ 添加参数</summary>
        <label class="insp-row"><span>key</span><input id="np-key" maxlength="64" /></label>
        <label class="insp-row"><span>名称</span><input id="np-label" maxlength="40" /></label>
        <label class="insp-row"><span>类型</span><select id="np-type"><option value="number">number</option><option value="enum">enum</option><option value="boolean">boolean</option></select></label>
        <div id="np-number-fields">
          <label class="insp-row"><span>min</span><input id="np-min" type="number" value="0" /></label>
          <label class="insp-row"><span>max</span><input id="np-max" type="number" value="10" /></label>
          <label class="insp-row"><span>step</span><input id="np-step" type="number" value="1" /></label>
        </div>
        <div id="np-enum-fields">
          <label class="insp-row"><span>选项(逗号分隔)</span><input id="np-options" /></label>
        </div>
        <label class="insp-row"><span>默认值</span><input id="np-default" /></label>
        <button id="np-add" class="tool">确认添加</button>
      </details>
      <div class="cat">操作</div>
      <div class="btn-row">
        <button id="m-undo" class="tool">撤销</button>
        <button id="m-redo" class="tool">重做</button>
      </div>
      <div class="btn-row">
        <button id="m-save" class="tool">保存到云</button>
        <button id="m-export" class="tool">导出</button>
        <button id="m-new" class="tool">新建</button>
      </div>
      <label class="tool file-btn">导入<input id="m-import" type="file" accept=".json" hidden /></label>
      <div class="cat">模型库 <span id="lib-state"></span></div>
      <div id="model-library"></div>
    </div>
    <div class="panel panel-right">
      <div id="sel-info"></div>
      <div id="inspector"></div>
      <div id="model-status"></div>
    </div>
  `;
  parent.appendChild(root);

  const q = <T extends HTMLElement>(sel: string): T => {
    const el = root.querySelector(sel);
    if (!(el instanceof HTMLElement)) throw new Error(`missing element ${sel}`);
    return el as T;
  };
  const input = <T extends HTMLInputElement | HTMLSelectElement>(sel: string): T => q<T>(sel);

  const idInput = input<HTMLInputElement>("#m-id");
  const titleInput = input<HTMLInputElement>("#m-title");
  const layerSel = input<HTMLSelectElement>("#m-layer");
  const catSel = input<HTMLSelectElement>("#m-category");
  const partsList = q<HTMLDivElement>("#parts-list");
  const paramsList = q<HTMLDivElement>("#params-list");
  const inspector = q<HTMLDivElement>("#inspector");
  const selInfo = q<HTMLDivElement>("#sel-info");
  const status = q<HTMLDivElement>("#model-status");
  const libList = q<HTMLDivElement>("#model-library");
  const libState = q<HTMLSpanElement>("#lib-state");

  let transient: string | null = null;
  let transientTimer: number | undefined;

  // --- Left panel wiring --------------------------------------------------

  idInput.addEventListener("change", () => doc.setMeta({ id: idInput.value.trim() }));
  titleInput.addEventListener("change", () => doc.setMeta({ title: titleInput.value }));
  layerSel.addEventListener("change", () => doc.setMeta({ layer: layerSel.value as ModelDef["layer"] }));
  catSel.addEventListener("change", () => doc.setMeta({ category: catSel.value as ModelDef["category"] }));

  for (const btn of Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-add]"))) {
    btn.addEventListener("click", () => {
      actions.addPrimitive(btn.dataset.add as ModelPart["kind"]);
    });
  }

  q<HTMLButtonElement>("#m-undo").addEventListener("click", () => doc.undo());
  q<HTMLButtonElement>("#m-redo").addEventListener("click", () => doc.redo());
  q<HTMLButtonElement>("#m-save").addEventListener("click", () => void actions.save());
  q<HTMLButtonElement>("#m-new").addEventListener("click", () => doc.reset());
  q<HTMLButtonElement>("#m-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(doc.toDef(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${doc.def.id || "model"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  q<HTMLInputElement>("#m-import").addEventListener("change", (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      const parsed = safeParseModelDef(JSON.parse(text));
      if (!parsed.success) {
        setStatus(`导入失败: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
        return;
      }
      doc.load(parsed.data as unknown as ModelDef);
      setStatus(`已导入: ${parsed.data.title}`);
    }).catch((err: unknown) => setStatus(`导入失败: ${String(err)}`));
  });

  q<HTMLButtonElement>("#np-add").addEventListener("click", () => {
    const key = q<HTMLInputElement>("#np-key").value.trim();
    const label = q<HTMLInputElement>("#np-label").value.trim() || key;
    const type = q<HTMLSelectElement>("#np-type").value as ModelParamDef["type"];
    if (!key) return;
    const params: ModelParamDef[] = [...(doc.def.params ?? [])];
    if (type === "number") {
      const min = Number(q<HTMLInputElement>("#np-min").value) || 0;
      const max = Number(q<HTMLInputElement>("#np-max").value) || 10;
      const step = Number(q<HTMLInputElement>("#np-step").value) || 1;
      const dflt = Number(q<HTMLInputElement>("#np-default").value) || min;
      params.push({ key, label, type: "number", min, max: Math.max(min, max), step, default: Math.min(Math.max(dflt, min), max) });
    } else if (type === "enum") {
      const options = q<HTMLInputElement>("#np-options").value.split(",").map((s) => s.trim()).filter(Boolean);
      if (options.length === 0) return;
      const dflt = q<HTMLInputElement>("#np-default").value;
      params.push({ key, label, type: "enum", options, default: options.includes(dflt) ? dflt : (options[0] as string) });
    } else {
      const dflt = q<HTMLInputElement>("#np-default").value === "true";
      params.push({ key, label, type: "boolean", default: dflt });
    }
    doc.setParams(params);
    setStatus(`参数已添加: ${key}`);
  });

  // --- Parts / params / inspector rendering -------------------------------

  function renderParts(): void {
    const count = q<HTMLSpanElement>("#part-count");
    count.textContent = `${doc.partCount}`;
    partsList.innerHTML = "";
    for (const part of doc.def.parts) {
      const row = document.createElement("div");
      row.className = `pal-row${doc.selection === part.id ? " active" : ""}`;
      const btn = document.createElement("button");
      btn.className = "pal-item grow";
      btn.textContent = `${part.kind} · ${part.id}`;
      btn.addEventListener("click", () => {
        doc.selection = doc.selection === part.id ? null : part.id;
        refresh();
      });
      const del = document.createElement("button");
      del.className = "pal-x";
      del.textContent = "✕";
      del.title = "删除部件";
      del.addEventListener("click", () => doc.removePart(part.id));
      row.appendChild(btn);
      row.appendChild(del);
      partsList.appendChild(row);
    }
  }

  function renderParams(): void {
    paramsList.innerHTML = "";
    const defs = doc.def.params ?? [];
    if (defs.length === 0) {
      paramsList.innerHTML = `<div class="hint">无参数 — 数值字段旁的 ƒ 按钮可把尺寸/位置绑到参数</div>`;
      return;
    }
    for (const p of defs) {
      const row = document.createElement("div");
      row.className = "param-row";
      const label = document.createElement("span");
      label.textContent = `${p.label} (${p.key})`;
      const del = document.createElement("button");
      del.className = "pal-x";
      del.textContent = "✕";
      del.title = "删除参数（绑定它的字段会失效）";
      del.addEventListener("click", () => {
        doc.setParams((doc.def.params ?? []).filter((d) => d.key !== p.key));
      });
      row.appendChild(label);
      if (p.type === "number") {
        const slider = document.createElement("input");
        slider.type = "range";
        slider.min = String(p.min);
        slider.max = String(p.max);
        slider.step = String(p.step);
        const v = doc.preview[p.key];
        slider.value = String(typeof v === "number" ? v : p.default);
        const val = document.createElement("span");
        val.className = "param-val";
        val.textContent = String(slider.value);
        slider.addEventListener("input", () => {
          val.textContent = slider.value;
          doc.setPreviewValue(p.key, Number(slider.value));
        });
        row.appendChild(slider);
        row.appendChild(val);
      } else if (p.type === "enum") {
        const sel = document.createElement("select");
        for (const o of p.options) {
          const opt = document.createElement("option");
          opt.value = o;
          opt.textContent = o;
          sel.appendChild(opt);
        }
        sel.value = typeof doc.preview[p.key] === "string" ? String(doc.preview[p.key]) : p.default;
        sel.addEventListener("change", () => doc.setPreviewValue(p.key, sel.value));
        row.appendChild(sel);
      } else {
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = typeof doc.preview[p.key] === "boolean" ? Boolean(doc.preview[p.key]) : p.default;
        cb.addEventListener("change", () => doc.setPreviewValue(p.key, cb.checked));
        row.appendChild(cb);
      }
      row.appendChild(del);
      paramsList.appendChild(row);
    }
  }

  /**
   * Clone-edit-replace: every inspector edit goes through a fresh clone so
   * replacePart's undo snapshot captures the PRE-mutation state (direct
   * edits on the live part would make the edit un-undoable).
   */
  function editPart(partId: string, fn: (clone: ModelPart) => void): void {
    if (doc.selection !== partId) return;
    const cur = doc.selectedPart();
    if (!cur) return;
    const clone = structuredClone(cur) as ModelPart;
    fn(clone);
    doc.replacePart(clone);
    refresh();
  }

  function bindingEditor(partId: string, path: string): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "bind-row";
    const numParams = (doc.def.params ?? []).filter((p) => p.type === "number");
    const paramSel = document.createElement("select");
    for (const p of numParams) {
      const opt = document.createElement("option");
      opt.value = p.key;
      opt.textContent = `${p.label} (${p.key})`;
      paramSel.appendChild(opt);
    }
    const multIn = document.createElement("input");
    multIn.type = "number";
    multIn.step = "0.1";
    multIn.value = "1";
    multIn.title = "倍率 mult";
    const addIn = document.createElement("input");
    addIn.type = "number";
    addIn.step = "0.1";
    addIn.value = "0";
    addIn.title = "偏移 add";
    const apply = document.createElement("button");
    apply.className = "pal-x wide";
    apply.textContent = "绑定";
    apply.addEventListener("click", () => {
      if (!paramSel.value) return;
      editPart(partId, (clone) => {
        setNumericField(clone, path, { param: paramSel.value, mult: Number(multIn.value) || 1, add: Number(addIn.value) || 0 });
      });
    });
    const unbind = document.createElement("button");
    unbind.className = "pal-x wide";
    unbind.textContent = "解除";
    unbind.addEventListener("click", () => {
      editPart(partId, (clone) => {
        const cur = getNumericField(clone, path);
        const value = typeof cur === "object" && cur !== null ? resolveBindingValue(doc, cur) : typeof cur === "number" ? cur : 0;
        setNumericField(clone, path, value);
      });
    });
    wrap.appendChild(paramSel);
    wrap.appendChild(multIn);
    wrap.appendChild(addIn);
    wrap.appendChild(apply);
    wrap.appendChild(unbind);
    return wrap;
  }

  function numField(
    part: ModelPart,
    path: string,
    label: string,
    step: number,
  ): HTMLElement {
    const current = getNumericField(part, path);
    const row = document.createElement("label");
    row.className = "insp-row";
    const span = document.createElement("span");
    span.textContent = label;
    const inp = document.createElement("input");
    inp.type = "number";
    inp.step = String(step);
    const shown = typeof current === "object" && current !== null ? resolveBindingValue(doc, current) : (current ?? 0);
    inp.value = String(shown);
    inp.addEventListener("change", () => {
      editPart(part.id, (clone) => {
        setNumericField(clone, path, Number(inp.value));
      });
    });
    const bindBtn = document.createElement("button");
    bindBtn.className = "pal-x bind-btn";
    bindBtn.textContent = "ƒ";
    bindBtn.title = "绑定到参数";
    bindBtn.addEventListener("click", () => {
      const existing = row.nextElementSibling;
      if (existing?.classList.contains("bind-row")) {
        existing.remove();
        return;
      }
      const editor = bindingEditor(part.id, path);
      row.parentElement?.insertBefore(editor, row.nextSibling);
    });
    row.appendChild(span);
    row.appendChild(inp);
    row.appendChild(bindBtn);
    return row;
  }

  function renderInspector(): void {
    inspector.innerHTML = "";
    const part = doc.selectedPart();
    if (!part) {
      selInfo.textContent = "未选中部件 — 点击原语添加，点击场景部件选择";
      return;
    }
    selInfo.textContent = `选中: ${part.kind} · ${part.id}`;
    if (part.kind === "box") {
      inspector.appendChild(numField(part, "size.0", "宽 X", 0.25));
      inspector.appendChild(numField(part, "size.1", "高 Y", 0.25));
      inspector.appendChild(numField(part, "size.2", "深 Z", 0.25));
    }
    if (part.kind === "cylinder") {
      inspector.appendChild(numField(part, "diameter", "直径", 0.25));
      inspector.appendChild(numField(part, "diameterTop", "顶径(=直径为圆柱)", 0.25));
      inspector.appendChild(numField(part, "height", "高", 0.25));
      const tessRow = document.createElement("label");
      tessRow.className = "insp-row";
      tessRow.innerHTML = `<span>棱数</span><input id="tess-in" type="number" min="3" max="64" value="${part.tess ?? 12}" />`;
      tessRow.querySelector("input")?.addEventListener("change", (ev) => {
        editPart(part.id, (clone) => {
          if (clone.kind !== "cylinder") return;
          clone.tess = Math.max(3, Math.min(64, Number((ev.target as HTMLInputElement).value) || 12));
        });
      });
      inspector.appendChild(tessRow);
    }
    if (part.kind === "cone") {
      inspector.appendChild(numField(part, "diameter", "直径", 0.25));
      inspector.appendChild(numField(part, "height", "高", 0.25));
    }
    if (part.kind === "sphere") {
      inspector.appendChild(numField(part, "diameter", "直径", 0.25));
    }
    if (part.kind === "extrude") {
      inspector.appendChild(numField(part, "depth", "厚度", 0.25));
      const profWrap = document.createElement("div");
      profWrap.className = "profile-editor";
      profWrap.innerHTML = `<div class="hint">轮廓点 (x, z) — 至少 3 点</div>`;
      part.profile.forEach(([px, pz], i) => {
        const row = document.createElement("label");
        row.className = "insp-row profile-point";
        row.innerHTML = `<span>#${i}</span>`;
        const xIn = document.createElement("input");
        xIn.type = "number"; xIn.step = "0.25"; xIn.value = String(px);
        const zIn = document.createElement("input");
        zIn.type = "number"; zIn.step = "0.25"; zIn.value = String(pz);
        const commit = () => {
          editPart(part.id, (clone) => {
            if (clone.kind !== "extrude") return;
            clone.profile[i] = [Number(xIn.value) || 0, Number(zIn.value) || 0];
          });
        };
        xIn.addEventListener("change", commit);
        zIn.addEventListener("change", commit);
        const del = document.createElement("button");
        del.className = "pal-x";
        del.textContent = "✕";
        del.addEventListener("click", () => {
          editPart(part.id, (clone) => {
            if (clone.kind !== "extrude") return;
            if (clone.profile.length <= 3) return;
            clone.profile.splice(i, 1);
          });
        });
        row.appendChild(xIn);
        row.appendChild(zIn);
        row.appendChild(del);
        profWrap.appendChild(row);
      });
      const addPt = document.createElement("button");
      addPt.className = "tool";
      addPt.textContent = "＋ 轮廓点";
      addPt.addEventListener("click", () => {
        editPart(part.id, (clone) => {
          if (clone.kind !== "extrude") return;
          const last = clone.profile[clone.profile.length - 1] ?? [0, 0];
          clone.profile.push([last[0] + 1, last[1] + 1]);
        });
      });
      profWrap.appendChild(addPt);
      inspector.appendChild(profWrap);
    }
    // Transform rows (all kinds).
    for (const [i, label] of ["X", "Y", "Z"].entries()) {
      inspector.appendChild(numField(part, `pos.${i}`, `位置 ${label}`, 0.25));
    }
    for (const [i, label] of ["X", "Y", "Z"].entries()) {
      inspector.appendChild(numField(part, `rot.${i}`, `旋转 ${label}°`, 5));
    }
    // Color swatches + hex.
    const colorRow = document.createElement("div");
    colorRow.className = "insp-row color-row";
    const colorSpan = document.createElement("span");
    colorSpan.textContent = "颜色";
    const swatches = document.createElement("div");
    swatches.className = "swatches";
    for (const c of PRESET_COLORS) {
      const sw = document.createElement("button");
      sw.className = `swatch${part.color.toLowerCase() === c ? " active" : ""}`;
      sw.style.background = c;
      sw.title = c;
      sw.addEventListener("click", () => {
        editPart(part.id, (clone) => {
          clone.color = c;
        });
      });
      swatches.appendChild(sw);
    }
    const hexIn = document.createElement("input");
    hexIn.className = "hex-in";
    hexIn.value = part.color;
    hexIn.maxLength = 7;
    hexIn.addEventListener("change", () => {
      if (!/^#[0-9a-fA-F]{6}$/.test(hexIn.value)) return;
      editPart(part.id, (clone) => {
        clone.color = hexIn.value;
      });
    });
    colorRow.appendChild(colorSpan);
    colorRow.appendChild(swatches);
    colorRow.appendChild(hexIn);
    inspector.appendChild(colorRow);
    // visibleIf.
    const visRow = document.createElement("label");
    visRow.className = "insp-row";
    const params = doc.def.params ?? [];
    const visSel = document.createElement("select");
    const noneOpt = document.createElement("option");
    noneOpt.value = "";
    noneOpt.textContent = "始终可见";
    visSel.appendChild(noneOpt);
    for (const p of params) {
      if (p.type === "number") continue;
      const opt = document.createElement("option");
      opt.value = p.key;
      opt.textContent = `仅当 ${p.label}`;
      visSel.appendChild(opt);
    }
    visSel.value = part.visibleIf?.param ?? "";
    const eqIn = document.createElement("input");
    eqIn.placeholder = "等于";
    if (part.visibleIf) eqIn.value = String(part.visibleIf.equals);
    const eqValOf = (raw: string): number | boolean | string =>
      raw === "true" ? true : raw === "false" ? false : Number.isFinite(Number(raw)) && raw !== "" ? Number(raw) : raw;
    visSel.addEventListener("change", () => {
      editPart(part.id, (clone) => {
        if (!visSel.value) {
          delete clone.visibleIf;
        } else {
          clone.visibleIf = { param: visSel.value, equals: eqValOf(eqIn.value) };
        }
      });
    });
    eqIn.addEventListener("change", () => {
      editPart(part.id, (clone) => {
        if (!clone.visibleIf) return;
        clone.visibleIf = { param: clone.visibleIf.param, equals: eqValOf(eqIn.value) };
      });
    });
    visRow.appendChild(visSel);
    visRow.appendChild(eqIn);
    inspector.appendChild(visRow);
    // Actions.
    const btnRow = document.createElement("div");
    btnRow.className = "btn-row";
    const dup = document.createElement("button");
    dup.className = "tool";
    dup.textContent = "复制部件";
    dup.addEventListener("click", () => doc.duplicatePart(part.id));
    const del = document.createElement("button");
    del.className = "tool";
    del.textContent = "删除部件";
    del.addEventListener("click", () => doc.removePart(part.id));
    btnRow.appendChild(dup);
    btnRow.appendChild(del);
    inspector.appendChild(btnRow);
  }

  function renderLibrary(): void {
    libList.innerHTML = "";
    if (!isModelsApiConfigured()) {
      libState.textContent = "未配置";
      libList.innerHTML = `<div class="hint">云端未配置 — 导出/导入 JSON 依然可用</div>`;
      return;
    }
    libState.textContent = "…";
    void listModelRows()
      .then((rows) => {
        libState.textContent = `${rows.length} 个`;
        if (rows.length === 0) {
          libList.innerHTML = `<div class="hint">库还是空的 — 做一个保存进来</div>`;
          return;
        }
        for (const r of rows) {
          const row = document.createElement("div");
          row.className = "pal-row";
          const btn = document.createElement("button");
          btn.className = "pal-item grow";
          btn.textContent = `${r.title} (${r.id})`;
          btn.addEventListener("click", () => {
            setStatus(`载入 ${r.id}…`);
            void fetchModelRow(r.id)
              .then((full) => {
                if (!full) {
                  setStatus(`不存在: ${r.id}`);
                  return;
                }
                const parsed = safeParseModelDef(full.data);
                if (!parsed.success) {
                  setStatus(`配方不合法: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
                  return;
                }
                doc.load(parsed.data as unknown as ModelDef);
                setStatus(`已载入: ${parsed.data.title}`);
              })
              .catch((err: unknown) => setStatus(`载入失败: ${String(err)}`));
          });
          row.appendChild(btn);
          libList.appendChild(row);
        }
      })
      .catch((err: unknown) => {
        libState.textContent = "失败";
        libList.innerHTML = `<div class="hint">${err instanceof Error ? err.message : String(err)}</div>`;
      });
  }

  function defaultStatus(): string {
    return `${doc.def.title} · ${doc.partCount} 部件 · ${doc.def.id}`;
  }

  function setStatus(msg: string): void {
    transient = msg;
    if (transientTimer !== undefined) window.clearTimeout(transientTimer);
    transientTimer = window.setTimeout(() => {
      transient = null;
      refresh();
    }, 4000);
    status.textContent = msg;
  }

  function refresh(): void {
    idInput.value = doc.def.id;
    titleInput.value = doc.def.title;
    layerSel.value = doc.def.layer;
    catSel.value = doc.def.category;
    renderParts();
    renderParams();
    renderInspector();
    q<HTMLButtonElement>("#m-undo").disabled = !doc.canUndo;
    q<HTMLButtonElement>("#m-redo").disabled = !doc.canRedo;
    if (!transient) status.textContent = defaultStatus();
  }

  void refresh();
  renderLibrary();

  return { root, refresh, setStatus };
}
