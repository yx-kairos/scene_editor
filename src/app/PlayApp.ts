import { createEngine } from "../engine/createEngine";
import { createEditorScene } from "../engine/createScene";
import { loadSceneFromData } from "../core/scene/loadScene";
import {
  fetchSceneRow,
  isScenesApiConfigured,
} from "../core/net/scenesApi";
import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { SceneJSON } from "../core/scene/types";
import demoBlock from "../../fixtures/demo_block.json" with { type: "json" };
import { GRID_SIZE } from "../core/scene/types";

function setHud(html: string): void {
  const el = document.getElementById("hud");
  if (el) {
    el.innerHTML = html;
  }
}

/**
 * Read-only play mode (P5): mapId → Supabase → SceneJSON → meshes.
 * Falls back to the bundled fixture whenever the cloud is unavailable,
 * so the app always shows a scene even offline.
 */
export function startPlayApp(
  canvas: HTMLCanvasElement,
  urlMapId: string | null = null,
): void {
  const engine = createEngine(canvas);
  const { scene, camera } = createEditorScene(engine, { helpers: false });

  const loadAndRender = (data: unknown, sourceLabel: string): void => {
    try {
      const sceneData = loadSceneFromData(scene, data);
      frameContent(sceneData, camera);
      setHud(
        `<strong>试玩模式</strong><br/>${sceneData.title} · ${sceneData.entities.length} 实体 · 来源: ${sourceLabel}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setHud(`<strong style="color:#ff8a8a">地图加载失败</strong><br/>${message}`);
      console.error(err);
    }
  };

  if (urlMapId && isScenesApiConfigured()) {
    setHud("<strong>试玩模式</strong><br/>云端加载中…");
    fetchSceneRow(urlMapId)
      .then((row) => loadAndRender(row.data, `mapId=${urlMapId}`))
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        setHud(`<strong style="color:#ff8a8a">云端加载失败，回退内置图</strong><br/>${message}`);
        loadAndRender(demoBlock, "内置兜底图");
      });
  } else {
    if (urlMapId) {
      setHud("<strong>试玩模式</strong><br/>云未配置，显示内置示例");
    }
    loadAndRender(demoBlock, urlMapId ? "内置兜底图" : "内置示例");
  }

  engine.runRenderLoop(() => {
    scene.render();
  });
}

function frameContent(sceneData: SceneJSON, camera: ArcRotateCamera): void {
  const entities = sceneData.entities;
  if (entities.length === 0) return;
  let cx = 0;
  let cz = 0;
  for (const e of entities) {
    cx += e.gx;
    cz += e.gz;
  }
  cx = (cx / entities.length) * GRID_SIZE;
  cz = (cz / entities.length) * GRID_SIZE;
  camera.setTarget(camera.getTarget().copyFromFloats(cx, 0, cz));
}
