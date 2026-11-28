import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { gridToWorld, type EntityInstance } from "../scene/types";
import { propDark, propMetal } from "./materials";

export function createProp(scene: Scene, instance: EntityInstance): AbstractMesh {
  const root = new TransformNode(`${instance.type}_${instance.id}`, scene);
  root.metadata = { entityId: instance.id, type: instance.type };
  const { x, y, z } = gridToWorld(instance.gx, instance.gz);
  root.position.set(x, y, z);
  root.rotation.y = (instance.rotY * Math.PI) / 180;

  let primary: AbstractMesh;

  switch (instance.type) {
    case "prop_streetlight": {
      const pole = MeshBuilder.CreateCylinder(
        `${instance.id}_pole`,
        { height: 5.5, diameter: 0.18, tessellation: 10 },
        scene,
      );
      pole.position.y = 2.75;
      pole.material = propMetal(scene);
      pole.parent = root;
      pole.metadata = root.metadata;
      pole.isPickable = true;

      const head = MeshBuilder.CreateBox(
        `${instance.id}_head`,
        { width: 0.7, height: 0.15, depth: 0.35 },
        scene,
      );
      head.position.set(0.25, 5.4, 0);
      head.material = propDark(scene);
      head.parent = root;
      head.metadata = root.metadata;
      head.isPickable = true;
      primary = pole;
      break;
    }
    case "prop_bin": {
      const bin = MeshBuilder.CreateCylinder(
        `${instance.id}_bin`,
        { height: 1.0, diameter: 0.55, tessellation: 12 },
        scene,
      );
      bin.position.y = 0.5;
      bin.material = propDark(scene);
      bin.parent = root;
      bin.metadata = root.metadata;
      bin.isPickable = true;
      primary = bin;
      break;
    }
    case "prop_bench":
    default: {
      const seat = MeshBuilder.CreateBox(
        `${instance.id}_seat`,
        { width: 1.6, height: 0.12, depth: 0.45 },
        scene,
      );
      seat.position.y = 0.45;
      seat.material = propMetal(scene);
      seat.parent = root;
      seat.metadata = root.metadata;
      seat.isPickable = true;

      const legL = MeshBuilder.CreateBox(
        `${instance.id}_legL`,
        { width: 0.1, height: 0.45, depth: 0.4 },
        scene,
      );
      legL.position.set(-0.65, 0.225, 0);
      legL.material = propDark(scene);
      legL.parent = root;
      legL.metadata = root.metadata;

      const legR = legL.clone(`${instance.id}_legR`);
      legR.position.x = 0.65;
      legR.parent = root;
      legR.metadata = root.metadata;

      primary = seat;
      break;
    }
  }

  primary.name = `${instance.type}_${instance.id}`;
  return primary;
}
