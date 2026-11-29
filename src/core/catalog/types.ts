import type { CatalogTypeId, RotY } from "../scene/types";

/** Canonical list — keep in sync with registry entries and Zod enum. */
export const CATALOG_TYPE_IDS = [
  "road_straight",
  "road_corner",
  "road_t",
  "road_cross",
  "road_end",
  "ground_grass",
  "ground_plaza",
  "bldg_1f",
  "bldg_2f",
  "bldg_3f",
  "prop_streetlight",
  "prop_bin",
  "prop_bench",
  "spawn_player",
  "trigger_box",
  "model_ref",
] as const satisfies readonly CatalogTypeId[];

const set = new Set<string>(CATALOG_TYPE_IDS);

export function hasCatalogType(type: string): type is CatalogTypeId {
  return set.has(type);
}

export function listCatalogTypeIds(): readonly CatalogTypeId[] {
  return CATALOG_TYPE_IDS;
}

/**
 * Local-space road interfaces (before rotY is applied).
 * N = -Z, E = +X, S = +Z, W = -X in the part's own frame.
 */
export type Connections = {
  n: boolean;
  e: boolean;
  s: boolean;
  w: boolean;
};

/** base: at most one per cell (road/ground/building). overlay: coexists with base. */
export type EntityLayer = "base" | "overlay";

/** Whitelisted, editor-editable param on one catalog type. */
export type ParamDef =
  | {
      key: string;
      label: string;
      type: "enum";
      options: readonly string[];
      default: string;
    }
  | { key: string; label: string; type: "boolean"; default: boolean }
  | { key: string; label: string; type: "string"; default: string; maxLength?: number };

const DIRS = ["n", "e", "s", "w"] as const;
type Dir = (typeof DIRS)[number];

const DIR_VEC: Record<Dir, { x: number; z: number }> = {
  n: { x: 0, z: -1 },
  e: { x: 1, z: 0 },
  s: { x: 0, z: 1 },
  w: { x: -1, z: 0 },
};

/**
 * Rotate local-space connections into world space for an instance rotY.
 * Babylon Ry(+θ) maps local (x,z) → (x·cosθ + z·sinθ, −x·sinθ + z·cosθ),
 * so rotY=90 sends local N (−Z) to world W (−X).
 */
export function rotateConnections(c: Connections, rotY: RotY): Connections {
  const rad = (rotY * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad));
  const sin = Math.round(Math.sin(rad));
  const out = { n: false, e: false, s: false, w: false };
  for (const dir of DIRS) {
    if (!c[dir]) continue;
    const v = DIR_VEC[dir];
    const x = v.x * cos + v.z * sin;
    const z = -v.x * sin + v.z * cos;
    for (const d2 of DIRS) {
      const v2 = DIR_VEC[d2];
      if (v2.x === x && v2.z === z) {
        out[d2] = true;
        break;
      }
    }
  }
  return out;
}
