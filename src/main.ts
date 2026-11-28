import "./engine/sideEffects";
import { createEngine } from "./engine/createEngine";
import { createEditorScene } from "./engine/createScene";
import { loadSceneFromData } from "./core/scene/loadScene";
import { isScenesApiConfigured } from "./core/net/scenesApi";
import demoBlock from "../fixtures/demo_block.json" with { type: "json" };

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

  const engine = createEngine(canvas);
  const { scene, camera } = createEditorScene(engine);

  const result = loadSceneFromData(scene, demoBlock);

  // Frame camera on content centroid
  if (result.meshes.length > 0) {
    let cx = 0;
    let cz = 0;
    for (const m of result.meshes) {
      cx += m.getAbsolutePosition().x;
      cz += m.getAbsolutePosition().z;
    }
    cx /= result.meshes.length;
    cz /= result.meshes.length;
    camera.setTarget(camera.getTarget().copyFromFloats(cx, 0, cz));
  }

  setHud(
    `<strong>P0 加载器</strong><br/>` +
      `地图：${result.sceneData.title} <code>${result.sceneData.id}</code><br/>` +
      `实体：${result.sceneData.entities.length} · schema ${result.sceneData.schema} · grid ${result.sceneData.grid}m<br/>` +
      `Supabase：${isScenesApiConfigured() ? "已配置" : "未配置（离线 fixture）"}<br/>` +
      `<span style="opacity:.7">拖拽旋转 · 滚轮缩放 · 右键平移</span>`,
  );

  engine.runRenderLoop(() => {
    scene.render();
  });
}

try {
  main();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  setHud(`<strong style="color:#ff8a8a">加载失败</strong><br/>${message}`);
  console.error(err);
}
