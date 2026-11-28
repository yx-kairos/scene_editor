import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { GRID_SIZE, gridToWorld, type EntityInstance } from "../scene/types";
import { grass, plaza } from "./materials";

const THICK = 0.08;

export function createGround(scene: Scene, instance: EntityInstance): AbstractMesh {
  const mesh = MeshBuilder.CreateBox(
    `${instance.type}_${instance.id}`,
    { width: GRID_SIZE, height: THICK, depth: GRID_SIZE },
    scene,
  );
  const { x, y, z } = gridToWorld(instance.gx, instance.gz);
  mesh.position.set(x, y + THICK / 2, z);
  mesh.rotation.y = (instance.rotY * Math.PI) / 180;
  mesh.material = instance.type === "ground_plaza" ? plaza(scene) : grass(scene);
  mesh.isPickable = true;
  mesh.metadata = { entityId: instance.id, type: instance.type };
  return mesh;
}
