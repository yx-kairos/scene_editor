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
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const e of entities) {
    if (e.gx < minX) minX = e.gx;
    if (e.gx > maxX) maxX = e.gx;
    if (e.gz < minZ) minZ = e.gz;
    if (e.gz > maxZ) maxZ = e.gz;
  }
  const cx = ((minX + maxX) / 2) * GRID_SIZE;
  const cz = ((minZ + maxZ) / 2) * GRID_SIZE;
  // §15.7 相机构图：半径随地图尺寸缩放、视角压平成斜俯视（编辑器相机不变）
  const diagonal = Math.hypot((maxX - minX + 1) * GRID_SIZE, (maxZ - minZ + 1) * GRID_SIZE);
  camera.upperRadiusLimit = 600;
  camera.beta = Math.PI / 2.6;
  camera.radius = Math.min(600, Math.max(70, diagonal * 1.1));
  camera.setTarget(camera.getTarget().copyFromFloats(cx, 0, cz));
}
