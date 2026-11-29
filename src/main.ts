import "./engine/sideEffects";
import { startEditorApp } from "./app/EditorApp";
import { startPlayApp } from "./app/PlayApp";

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

  const params = new URLSearchParams(window.location.search);
  const mapId = params.get("mapId");
  const mode = params.get("mode") ?? "edit";

  if (mode === "play") {
    startPlayApp(canvas, mapId);
    return;
  }

  const hud = document.getElementById("hud");
  if (hud) {
    hud.innerHTML =
      "<strong>编辑器</strong><br/>点击选中 · 拖 Gizmo 吸附格点 · R 旋转 · Del 删除<br/><span style=\"opacity:.7\">右侧: 参数 / 导出导入 / 云端</span>";
  }
  startEditorApp(canvas, mapId);
}

try {
  main();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  setHud(`<strong style="color:#ff8a8a">启动失败</strong><br/>${message}`);
  console.error(err);
}
