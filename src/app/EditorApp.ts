import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { createEngine } from "../engine/createEngine";
import { createEditorScene } from "../engine/createScene";
import { SceneDocument } from "../core/scene/Document";
import { EditorHost } from "../editor/EditorHost";
import { mountEditorUI } from "../editor/ui";
import {
  fetchSceneRow,
  isScenesApiConfigured,
} from "../core/net/scenesApi";
import demoBlock from "../../fixtures/demo_block.json" with { type: "json" };
import { GRID_SIZE } from "../core/scene/types";

export function startEditorApp(
  canvas: HTMLCanvasElement,
  urlMapId: string | null = null,
): void {
  const engine = createEngine(canvas);
  const { scene, camera } = createEditorScene(engine);
  const doc = new SceneDocument(scene, demoBlock);

  frameContent(doc, camera);

  let ui: ReturnType<typeof mountEditorUI> | null = null;

  const editor = new EditorHost(scene, camera, doc, {
    onSelectionChange: () => ui?.refresh(),
    onDocumentChange: () => ui?.refresh(),
  });

  const app = document.getElementById("app");
  if (app) {
    ui = mountEditorUI(app, doc, editor);
  }

  // Cloud path: ?mapId=xxx loads over Supabase, fixture stays as fallback.
  if (urlMapId) {
    if (!isScenesApiConfigured()) {
      ui?.setStatus(`云未配置，继续显示内置示例（想要 ${urlMapId}）`);
    } else {
      ui?.setStatus(`云端加载中… mapId=${urlMapId}`);
      fetchSceneRow(urlMapId)
        .then((row) => {
          doc.replaceFromJSON(row.data);
          editor.clearSelection();
          frameContent(doc, camera);
          ui?.setStatus(`已加载「${row.title}」(${doc.entityCount} 实体)`);
          ui?.refresh();
        })
        .catch((err: unknown) => {
          ui?.setStatus(
            err instanceof Error ? err.message : "云端加载失败（显示内置示例）",
          );
        });
    }
  }

  engine.runRenderLoop(() => {
    scene.render();
  });
}

function frameContent(
  doc: SceneDocument,
  camera: ArcRotateCamera,
): void {
  const entities = doc.listEntities();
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
