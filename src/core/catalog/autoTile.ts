import type { CatalogTypeId, RotY } from "../scene/types";
import { rotateConnections, type Connections } from "./types";

export type ConnMask = Connections;
export type RoadPick = { type: CatalogTypeId; rotY: RotY };

/** Road parts in coverage order; each with its local-space default interfaces. */
const CANDIDATES: ReadonlyArray<{ type: CatalogTypeId; conns: Connections }> = [
  { type: "road_end", conns: { n: true, e: false, s: false, w: false } },
  { type: "road_straight", conns: { n: true, e: false, s: true, w: false } },
  { type: "road_corner", conns: { n: true, e: false, s: false, w: true } },
  { type: "road_t", conns: { n: true, e: true, s: false, w: true } },
  { type: "road_cross", conns: { n: true, e: true, s: true, w: true } },
];

/**
 * Pick the road part + rotY whose rotated interfaces exactly match a mask.
 * Every non-empty mask is covered by exactly one candidate; empty → null.
 */
export function pickRoadType(mask: ConnMask): RoadPick | null {
  if (!mask.n && !mask.e && !mask.s && !mask.w) return null;
  for (const cand of CANDIDATES) {
    for (const rotY of [0, 90, 180, 270] as const) {
      const rotated = rotateConnections(cand.conns, rotY);
      if (
        rotated.n === mask.n &&
        rotated.e === mask.e &&
        rotated.s === mask.s &&
        rotated.w === mask.w
      ) {
        return { type: cand.type, rotY };
      }
    }
  }
  return null;
}
