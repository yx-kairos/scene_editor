import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { GRID_SIZE, gridToWorld, type EntityInstance } from "../scene/types";
import { roadAsphalt, roadMarking, sidewalk } from "./materials";

const CELL = GRID_SIZE;
const ROAD_W = 8;
const SIDE_W = (CELL - ROAD_W) / 2;
const THICK = 0.15;

function attachMeta(root: TransformNode, instance: EntityInstance): void {
  root.metadata = { entityId: instance.id, type: instance.type };
}

/**
 * Fixed-spec road tiles. Geometry is illustrative but consistent:
 * - Cell is GRID_SIZE × GRID_SIZE
 * - Asphalt strip + sidewalk bands
 * - Variant mesh hints by type (corner/T/cross use different marking layout)
 */
export function createRoad(scene: Scene, instance: EntityInstance): AbstractMesh {
  const root = new TransformNode(`${instance.type}_${instance.id}`, scene);
  attachMeta(root, instance);

  const { x, y, z } = gridToWorld(instance.gx, instance.gz);
  root.position.set(x, y, z);
  root.rotation.y = (instance.rotY * Math.PI) / 180;

  const asphalt = MeshBuilder.CreateBox(
    `${instance.id}_asphalt`,
    { width: ROAD_W, height: THICK, depth: CELL },
    scene,
  );
  asphalt.position.y = THICK / 2;
  asphalt.material = roadAsphalt(scene);
  asphalt.parent = root;
  asphalt.isPickable = true;
  asphalt.metadata = root.metadata;

  // Sidewalks on ±X of local space (along road depth = Z)
  const left = MeshBuilder.CreateBox(
    `${instance.id}_side_l`,
    { width: SIDE_W, height: THICK * 1.2, depth: CELL },
    scene,
  );
  left.position.set(-(ROAD_W / 2 + SIDE_W / 2), THICK * 0.6, 0);
  left.material = sidewalk(scene);
  left.parent = root;
  left.isPickable = true;
  left.metadata = root.metadata;

  const right = left.clone(`${instance.id}_side_r`);
  right.position.x = ROAD_W / 2 + SIDE_W / 2;
  right.parent = root;
  right.metadata = root.metadata;

  const marking = instance.params?.marking ?? "dashed";
  if (marking !== "none") {
    addCenterMarkings(scene, root, instance, marking);
  }

  // Visual distinction for junction types: extra cross strip
  if (instance.type === "road_cross" || instance.type === "road_t") {
    const cross = MeshBuilder.CreateBox(
      `${instance.id}_cross`,
      { width: CELL, height: THICK * 0.95, depth: ROAD_W },
      scene,
    );
    cross.position.y = THICK / 2;
    cross.material = roadAsphalt(scene);
    cross.parent = root;
    cross.isPickable = true;
    cross.metadata = root.metadata;
  }

  if (instance.type === "road_corner") {
    const arm = MeshBuilder.CreateBox(
      `${instance.id}_arm`,
      { width: CELL / 2, height: THICK * 0.95, depth: ROAD_W },
      scene,
    );
    arm.position.set(CELL / 4, THICK / 2, 0);
    arm.material = roadAsphalt(scene);
    arm.parent = root;
    arm.isPickable = true;
    arm.metadata = root.metadata;
  }

  if (instance.type === "road_end") {
    const cap = MeshBuilder.CreateBox(
      `${instance.id}_cap`,
      { width: ROAD_W, height: THICK * 1.3, depth: 0.4 },
      scene,
    );
    cap.position.set(0, THICK * 0.65, CELL / 2 - 0.3);
    cap.material = sidewalk(scene);
    cap.parent = root;
    cap.metadata = root.metadata;
  }

  // Pick proxy: parent is TransformNode; return a pickable child as "primary"
  asphalt.name = `${instance.type}_${instance.id}`;
  return asphalt;
}

function addCenterMarkings(
  scene: Scene,
  root: TransformNode,
  instance: EntityInstance,
  marking: "dashed" | "solid",
): void {
  if (marking === "solid") {
    const line = MeshBuilder.CreateBox(
      `${instance.id}_line`,
      { width: 0.25, height: 0.04, depth: CELL * 0.9 },
      scene,
    );
    line.position.y = THICK + 0.02;
    line.material = roadMarking(scene);
    line.parent = root;
    line.isPickable = false;
    return;
  }

  const dashCount = 5;
  const dashLen = CELL / (dashCount * 2);
  for (let i = 0; i < dashCount; i++) {
    const dash = MeshBuilder.CreateBox(
      `${instance.id}_dash_${i}`,
      { width: 0.22, height: 0.04, depth: dashLen },
      scene,
    );
    const t = -CELL / 2 + dashLen + i * (CELL / dashCount);
    dash.position.set(0, THICK + 0.02, t);
    dash.material = roadMarking(scene);
    dash.parent = root;
    dash.isPickable = false;
  }
}
