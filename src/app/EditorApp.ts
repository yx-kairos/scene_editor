import { createEngine } from "../engine/createEngine";
import { createEditorScene } from "../engine/createScene";
import { SceneDocument } from "../core/scene/Document";
import { EditorHost } from "../editor/EditorHost";
import { mountEditorUI } from "../editor/ui";
import demoBlock from "../../fixtures/demo_block.json" with { type: "json" };

export function startEditorApp(canvas: HTMLCanvasElement): void {
  const engine = createEngine(canvas);
  const { scene, camera } = createEditorScene(engine);
  const doc = new SceneDocument(scene, demoBlock);

  // Frame content
  const entities = doc.listEntities();
  if (entities.length > 0) {
    let cx = 0;
    let cz = 0;
    for (const e of entities) {
      cx += e.gx;
      cz += e.gz;
    }
    cx = (cx / entities.length) * 16;
    cz = (cz / entities.length) * 16;
    camera.setTarget(camera.getTarget().copyFromFloats(cx, 0, cz));
  }

  let ui: ReturnType<typeof mountEditorUI> | null = null;

  const editor = new EditorHost(scene, camera, doc, {
    onSelectionChange: () => ui?.refresh(),
    onDocumentChange: () => ui?.refresh(),
  });

  const app = document.getElementById("app");
  if (app) {
    ui = mountEditorUI(app, doc, editor);
  }

  engine.runRenderLoop(() => {
    scene.render();
  });
}
