import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { gridToWorld, type EntityInstance } from "../scene/types";
import { logicSpawn, logicTrigger } from "./materials";

export function createLogic(scene: Scene, instance: EntityInstance): AbstractMesh {
  const isSpawn = instance.type === "spawn_player";
  const mesh = MeshBuilder.CreateBox(
    `${instance.type}_${instance.id}`,
    {
      width: isSpawn ? 1.2 : 4,
      height: isSpawn ? 2.0 : 2.5,
      depth: isSpawn ? 1.2 : 4,
    },
    scene,
  );
  const { x, z } = gridToWorld(instance.gx, instance.gz);
  mesh.position.set(x, isSpawn ? 1.0 : 1.25, z);
  mesh.rotation.y = (instance.rotY * Math.PI) / 180;
  mesh.material = isSpawn ? logicSpawn(scene) : logicTrigger(scene);
  mesh.isPickable = true;
  mesh.metadata = {
    entityId: instance.id,
    type: instance.type,
    action: instance.params?.action,
  };
  return mesh;
}
