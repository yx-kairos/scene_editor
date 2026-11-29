import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { GRID_SIZE } from "../core/scene/types";
import { baseSoil } from "../core/factory/materials";

export type EditorSceneOptions = {
  /** Editor-only helpers (grid lines). Play mode turns them off. */
  helpers?: boolean;
};

export type EditorScene = {
  scene: Scene;
  camera: ArcRotateCamera;
};

export function createEditorScene(
  engine: Engine,
  opts: EditorSceneOptions = {},
): EditorScene {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.08, 0.09, 0.11, 1);

  const camera = new ArcRotateCamera(
    "cam",
    -Math.PI / 4,
    Math.PI / 3.2,
    80,
    new Vector3(16, 0, 16),
    scene,
  );
  camera.lowerRadiusLimit = 12;
  camera.upperRadiusLimit = 220;
  camera.wheelPrecision = 20;
  camera.panningSensibility = 80;
  camera.attachControl(engine.getRenderingCanvas(), true);

  const hemi = new HemisphericLight("hemi", new Vector3(0.25, 1, 0.15), scene);
  hemi.intensity = 0.95;
  hemi.groundColor = new Color3(0.15, 0.15, 0.18);

  // Base terrain — visible and pickable everywhere, so tiles never float
  // over a void and placement clicks always have a hit target.
  const base = MeshBuilder.CreateGround(
    "__base_ground",
    { width: GRID_SIZE * 40, height: GRID_SIZE * 40, subdivisions: 1 },
    scene,
  );
  base.position.y = -0.05;
  base.material = baseSoil(scene);
  base.isPickable = true;

  if (opts.helpers !== false) {
    // Visual grid (not required for picking)
    const grid = MeshBuilder.CreateGround(
      "helper_grid",
      { width: GRID_SIZE * 24, height: GRID_SIZE * 24, subdivisions: 24 },
      scene,
    );
    grid.position.y = -0.02;
    const gridMat = new StandardMaterial("helper_grid_mat", scene);
    gridMat.diffuseColor = new Color3(0.12, 0.14, 0.16);
    gridMat.specularColor = Color3.Black();
    gridMat.wireframe = true;
    grid.material = gridMat;
    grid.isPickable = false;
  }

  return { scene, camera };
}
