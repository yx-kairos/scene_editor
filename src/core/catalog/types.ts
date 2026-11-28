import type { CatalogTypeId } from "../scene/types";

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
] as const satisfies readonly CatalogTypeId[];

const set = new Set<string>(CATALOG_TYPE_IDS);

export function hasCatalogType(type: string): type is CatalogTypeId {
  return set.has(type);
}

export function listCatalogTypeIds(): readonly CatalogTypeId[] {
  return CATALOG_TYPE_IDS;
}
