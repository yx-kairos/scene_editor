import "./engine/sideEffects";
import { startEditorApp } from "./app/EditorApp";

function setHud(html: string): void {
  const el = document.getElementById("hud");
  if (el) {
    el.innerHTML = html;
  }
}

function main(): void {
  const canvas = document.getElementById("renderCanvas");
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error("#renderCanvas not found");
  }

  const hud = document.getElementById("hud");
  if (hud) {
    hud.innerHTML =
      "<strong>P2 编辑器</strong><br/>点击选中 · 拖 Gizmo 吸附格点 · R 旋转 · Del 删除<br/><span style=\"opacity:.7\">右侧导出 / 导入 JSON</span>";
  }

  startEditorApp(canvas);
}

try {
  main();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  setHud(`<strong style="color:#ff8a8a">启动失败</strong><br/>${message}`);
  console.error(err);
}
