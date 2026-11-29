import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { GRID_SIZE, gridToWorld, type EntityInstance } from "../scene/types";
import { getCatalogEntry } from "../catalog/registry";
import type { Connections } from "../catalog/types";
import { roadAsphalt, roadMarking, sidewalk } from "./materials";

const CELL = GRID_SIZE;
const ROAD_W = 8;
const SIDE_W = (CELL - ROAD_W) / 2;
const THICK = 0.15;
const SIDE_H = 0.2;
const MARK_Y = THICK + 0.02;
/** Center-line margin from cell edge (meters). */
const MARK_MARGIN = 1;

type Dir = "n" | "e" | "s" | "w";
const DIRS: readonly Dir[] = ["n", "e", "s", "w"];

/** Offset of a cell edge along its axis (edge of the 16m cell). */
const EDGE = CELL / 2;

function attachMeta(root: TransformNode, instance: EntityInstance): void {
  root.metadata = { entityId: instance.id, type: instance.type };
}

/**
 * Fixed-spec road tiles generated from local-space interfaces:
 * - One asphalt arm (ROAD_W wide) toward each connected side + center pad
 * - Sidewalk bands on unconnected sides, corner fills where two meet
 * - Center marking only on a through axis (junctions stay unmarked)
 */
export function createRoad(scene: Scene, instance: EntityInstance): AbstractMesh {
  const entry = getCatalogEntry(instance.type);
  const conns: Connections = entry.connections ?? {
    n: false,
    e: false,
    s: false,
    w: false,
  };

  const root = new TransformNode(`${instance.type}_${instance.id}`, scene);
  attachMeta(root, instance);

  const { x, y, z } = gridToWorld(instance.gx, instance.gz);
  root.position.set(x, y, z);
  root.rotation.y = (instance.rotY * Math.PI) / 180;

  const asphaltMat = roadAsphalt(scene);

  // Center pad — the tile always has asphalt at its middle.
  const pad = MeshBuilder.CreateBox(
    `${instance.type}_${instance.id}`,
    { width: ROAD_W, height: THICK, depth: ROAD_W },
    scene,
  );
  pad.position.set(0, THICK / 2, 0);
  pad.material = asphaltMat;
  pad.parent = root;
  pad.isPickable = true;
  pad.metadata = root.metadata;

  for (const dir of DIRS) {
    if (conns[dir]) {
      addArm(scene, root, pad, dir, instance.id, asphaltMat);
    } else {
      addSidewalk(scene, root, dir, instance.id);
    }
  }

  addCornerFills(scene, root, conns, instance.id);
  addCenterMarking(scene, root, conns, instance);

  return pad;
}

function addArm(
  scene: Scene,
  root: TransformNode,
  pad: AbstractMesh,
  dir: Dir,
  id: string,
  material: ReturnType<typeof roadAsphalt>,
): void {
  const alongZ = dir === "n" || dir === "s";
  const arm = MeshBuilder.CreateBox(
    `${id}_arm_${dir}`,
    {
      width: alongZ ? ROAD_W : CELL / 2,
      height: THICK,
      depth: alongZ ? CELL / 2 : ROAD_W,
    },
    scene,
  );
  const sign = dir === "n" || dir === "w" ? -1 : 1;
  const off = EDGE / 2;
  arm.position.set(alongZ ? 0 : sign * off, THICK / 2, alongZ ? sign * off : 0);
  arm.material = material;
  arm.parent = root;
  arm.isPickable = true;
  arm.metadata = pad.metadata;
}

function addSidewalk(
  scene: Scene,
  root: TransformNode,
  dir: Dir,
  id: string,
): void {
  const alongZ = dir === "n" || dir === "s";
  // Slab stops short of the cell corners; corner fills close the gaps.
  const slab = MeshBuilder.CreateBox(
    `${id}_side_${dir}`,
    {
      width: alongZ ? CELL - 2 * SIDE_W : SIDE_W,
      height: SIDE_H,
      depth: alongZ ? SIDE_W : CELL - 2 * SIDE_W,
    },
    scene,
  );
  const edgeOff = EDGE - SIDE_W / 2;
  slab.position.set(
    alongZ ? 0 : (dir === "e" ? edgeOff : -edgeOff),
    SIDE_H / 2,
    alongZ ? (dir === "s" ? edgeOff : -edgeOff) : 0,
  );
  slab.material = sidewalk(scene);
  slab.parent = root;
  slab.isPickable = true;
  slab.metadata = root.metadata;
}

function addCornerFills(
  scene: Scene,
  root: TransformNode,
  conns: Connections,
  id: string,
): void {
  const corners: Array<{ z: 1 | -1; x: 1 | -1; key: string }> = [
    { z: -1, x: 1, key: "ne" },
    { z: 1, x: 1, key: "se" },
    { z: 1, x: -1, key: "sw" },
    { z: -1, x: -1, key: "nw" },
  ];
  for (const corner of corners) {
    const zBlocked = corner.z < 0 ? !conns.n : !conns.s;
    const xBlocked = corner.x < 0 ? !conns.w : !conns.e;
    if (!zBlocked || !xBlocked) continue;
    const off = EDGE - SIDE_W / 2;
    const fill = MeshBuilder.CreateBox(
      `${id}_corner_${corner.key}`,
      { width: SIDE_W, height: SIDE_H, depth: SIDE_W },
      scene,
    );
    fill.position.set(corner.x * off, SIDE_H / 2, corner.z * off);
    fill.material = sidewalk(scene);
    fill.parent = root;
    fill.isPickable = true;
    fill.metadata = root.metadata;
  }
}

/**
 * Draw a center line on an axis only when it is a real through axis:
 * both sides connected AND the perpendicular axis is not also a full pair
 * (straight and T get markings; cross junctions stay unmarked).
 */
function addCenterMarking(
  scene: Scene,
  root: TransformNode,
  conns: Connections,
  instance: EntityInstance,
): void {
  const marking = instance.params?.marking ?? "dashed";
  if (marking === "none") return;

  const zAxis = conns.n && conns.s && !(conns.e && conns.w);
  const xAxis = conns.e && conns.w && !(conns.n && conns.s);
  if (!zAxis && !xAxis) return;

  const len = CELL - 2 * MARK_MARGIN;
  if (marking === "solid") {
    const line = MeshBuilder.CreateBox(
      `${instance.id}_line`,
      { width: zAxis ? 0.25 : len, height: 0.04, depth: zAxis ? len : 0.25 },
      scene,
    );
    line.position.y = MARK_Y;
    line.material = roadMarking(scene);
    line.parent = root;
    line.isPickable = false;
    return;
  }

  const dashCount = 6;
  const dashLen = len / (2 * dashCount - 1);
  for (let i = 0; i < dashCount; i++) {
    const t = -len / 2 + dashLen / 2 + i * 2 * dashLen;
    const dash = MeshBuilder.CreateBox(
      `${instance.id}_dash_${i}`,
      {
        width: zAxis ? 0.22 : dashLen,
        height: 0.04,
        depth: zAxis ? dashLen : 0.22,
      },
      scene,
    );
    dash.position.set(zAxis ? 0 : t, MARK_Y, zAxis ? t : 0);
    dash.material = roadMarking(scene);
    dash.parent = root;
    dash.isPickable = false;
  }
}
