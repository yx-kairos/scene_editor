import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { GRID_SIZE, gridToWorld, type EntityInstance } from "../scene/types";
import { facade } from "./materials";

const FOOTPRINT = GRID_SIZE * 0.85;
const FLOOR_H = 3.5;

function floorsFor(type: EntityInstance["type"]): number {
  switch (type) {
    case "bldg_1f":
      return 1;
    case "bldg_2f":
      return 2;
    case "bldg_3f":
      return 3;
    default:
      return 1;
  }
}

export function createBuilding(scene: Scene, instance: EntityInstance): AbstractMesh {
  const floors = floorsFor(instance.type);
  const height = floors * FLOOR_H;
  const mesh = MeshBuilder.CreateBox(
    `${instance.type}_${instance.id}`,
    { width: FOOTPRINT, height, depth: FOOTPRINT },
    scene,
  );
  const { x, z } = gridToWorld(instance.gx, instance.gz);
  mesh.position.set(x, height / 2, z);
  mesh.rotation.y = (instance.rotY * Math.PI) / 180;
  mesh.material = facade(scene, instance.params?.facade ?? "concrete");
  mesh.isPickable = true;
  mesh.metadata = { entityId: instance.id, type: instance.type };
  return mesh;
}
