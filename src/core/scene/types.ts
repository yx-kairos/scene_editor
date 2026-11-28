/** SceneJSON v1 — intent only. Geometry is never stored here. */

export const GRID_SIZE = 16 as const;
export const SCHEMA_VERSION = 1 as const;

/** Four-way yaw only (degrees). */
export type RotY = 0 | 90 | 180 | 270;

export type CatalogTypeId =
  | "road_straight"
  | "road_corner"
  | "road_t"
  | "road_cross"
  | "road_end"
  | "ground_grass"
  | "ground_plaza"
  | "bldg_1f"
  | "bldg_2f"
  | "bldg_3f"
  | "prop_streetlight"
  | "prop_bin"
  | "prop_bench"
  | "spawn_player"
  | "trigger_box";

export type RoadMarking = "none" | "dashed" | "solid";
export type FacadeStyle = "concrete" | "brick" | "plaster";

export type EntityParams = {
  marking?: RoadMarking;
  facade?: FacadeStyle;
  lit?: boolean;
  action?: string;
};

export type EntityInstance = {
  id: string;
  type: CatalogTypeId;
  /** Grid X (integer). World X = gx * GRID_SIZE (cell center). */
  gx: number;
  /** Grid Z (integer). World Z = gz * GRID_SIZE (cell center). */
  gz: number;
  rotY: RotY;
  params?: EntityParams;
};

export type SceneJSON = {
  schema: typeof SCHEMA_VERSION;
  id: string;
  title: string;
  grid: typeof GRID_SIZE;
  entities: EntityInstance[];
  spawns?: {
    player?: {
      gx: number;
      gz: number;
      rotY?: RotY;
    };
  };
};

/** Convert grid coords to world position (cell center on XZ, Y=0). */
export function gridToWorld(gx: number, gz: number): {
  x: number;
  y: number;
  z: number;
} {
  return {
    x: gx * GRID_SIZE,
    y: 0,
    z: gz * GRID_SIZE,
  };
}
