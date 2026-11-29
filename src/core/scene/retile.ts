import {
  getCatalogEntry,
  pickRoadType,
  rotateConnections,
} from "../catalog/registry";
import type { Connections } from "../catalog/types";
import type { CatalogTypeId, EntityInstance, RotY } from "./types";

/**
 * Road auto-tiling as pure functions over a minimal host (the slice of
 * SceneDocument roads need). No Babylon here, so headless tests can exercise
 * the exact logic the editor uses — placement strokes and delete-retiling
 * share one implementation (CLAUDE.md §15.4).
 */

/** The slice of SceneDocument the retiler needs (mockable in tests). */
export type RoadTilerHost = {
  getRoadAt(gx: number, gz: number): EntityInstance | undefined;
  changeType(id: string, type: CatalogTypeId, rotY: RotY): void;
};

const NEIGHBOR: Record<"n" | "e" | "s" | "w", { dx: number; dz: number; opposite: keyof Connections }> = {
  n: { dx: 0, dz: -1, opposite: "s" },
  e: { dx: 1, dz: 0, opposite: "w" },
  s: { dx: 0, dz: 1, opposite: "n" },
  w: { dx: -1, dz: 0, opposite: "e" },
};

const DIRS = ["n", "e", "s", "w"] as const;
type Dir = (typeof DIRS)[number];

/** World connections of the road at a cell (null if the cell has no road). */
export function roadConnectionsAt(
  host: RoadTilerHost,
  gx: number,
  gz: number,
): Connections | null {
  const road = host.getRoadAt(gx, gz);
  if (!road) return null;
  const local = getCatalogEntry(road.type).connections;
  if (!local) return null;
  return rotateConnections(local, road.rotY);
}

/**
 * Interfaces a cell should have, given the roads around it.
 * Strict reciprocity: connect toward a neighbor only when that neighbor's
 * road interface points back at this cell.
 */
export function roadMaskForCell(
  host: RoadTilerHost,
  gx: number,
  gz: number,
): Connections {
  const n = roadConnectionsAt(host, gx, gz - 1);
  const e = roadConnectionsAt(host, gx + 1, gz);
  const s = roadConnectionsAt(host, gx, gz + 1);
  const w = roadConnectionsAt(host, gx - 1, gz);
  return {
    n: !!(n?.s),
    e: !!(e?.w),
    s: !!(s?.n),
    w: !!(w?.e),
  };
}

/** rotY that points a road_end's local N interface at the given world side. */
const END_ROTY_FACING: Record<Dir, RotY> = { n: 0, e: 270, s: 180, w: 90 };

/**
 * Re-pick the road at a cell so its interfaces match the neighbors.
 * Empty mask (no adjacent road points here): shrink to a road_end stub whose
 * interface points at a non-road side — preferring `prefer` (typically the
 * cell a road just left, so stubs point into the gap), then the direction
 * the road already faces (shrink in place), then any void side.
 */
export function retileRoadAt(
  host: RoadTilerHost,
  gx: number,
  gz: number,
  prefer?: Dir,
): void {
  const existing = host.getRoadAt(gx, gz);
  if (!existing) return;
  const mask = roadMaskForCell(host, gx, gz);
  const picked = pickRoadType(mask);
  if (picked) {
    if (existing.type !== picked.type || existing.rotY !== picked.rotY) {
      host.changeType(existing.id, picked.type, picked.rotY);
    }
    return;
  }

  const world = roadConnectionsAt(host, gx, gz);
  const isVoid = (d: Dir): boolean =>
    host.getRoadAt(gx + NEIGHBOR[d].dx, gz + NEIGHBOR[d].dz) === undefined;
  const faced =
    (prefer !== undefined && isVoid(prefer) ? prefer : undefined) ??
    DIRS.find((d) => world?.[d] && isVoid(d)) ??
    DIRS.find((d) => isVoid(d)) ??
    "n";
  const rotY = END_ROTY_FACING[faced];
  if (existing.type !== "road_end" || existing.rotY !== rotY) {
    host.changeType(existing.id, "road_end", rotY);
  }
}

/** Re-tile the four neighbor cells of (gx, gz) — call after a road leaves. */
export function retileRoadNeighborsOf(
  host: RoadTilerHost,
  gx: number,
  gz: number,
): void {
  for (const [dx, dz, prefer] of [
    [0, -1, "s"],
    [1, 0, "w"],
    [0, 1, "n"],
    [-1, 0, "e"],
  ] as const) {
    retileRoadAt(host, gx + dx, gz + dz, prefer);
  }
}
