import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { CatalogTypeId, EntityInstance } from "../scene/types";
import { createRoad } from "../factory/roads";
import { createGround } from "../factory/ground";
import { createBuilding } from "../factory/buildings";
import { createProp } from "../factory/props";
import { createLogic } from "../factory/logic";
import { hasCatalogType as hasType } from "./types";

export { hasCatalogType, listCatalogTypeIds } from "./types";

export type FactoryContext = {
  scene: Scene;
};

export type CatalogEntry = {
  type: CatalogTypeId;
  category: "road" | "ground" | "building" | "prop" | "logic";
  label: string;
  /** Occupies one grid cell in v0. */
  footprint: { w: 1; d: 1 };
  create: (ctx: FactoryContext, instance: EntityInstance) => AbstractMesh;
};

const entries: CatalogEntry[] = [
  {
    type: "road_straight",
    category: "road",
    label: "直线道路",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "road_corner",
    category: "road",
    label: "转角道路",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "road_t",
    category: "road",
    label: "T 字路口",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "road_cross",
    category: "road",
    label: "十字路口",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "road_end",
    category: "road",
    label: "尽端路",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "ground_grass",
    category: "ground",
    label: "草地",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createGround(ctx.scene, inst),
  },
  {
    type: "ground_plaza",
    category: "ground",
    label: "广场",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createGround(ctx.scene, inst),
  },
  {
    type: "bldg_1f",
    category: "building",
    label: "一层建筑",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createBuilding(ctx.scene, inst),
  },
  {
    type: "bldg_2f",
    category: "building",
    label: "两层建筑",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createBuilding(ctx.scene, inst),
  },
  {
    type: "bldg_3f",
    category: "building",
    label: "三层建筑",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createBuilding(ctx.scene, inst),
  },
  {
    type: "prop_streetlight",
    category: "prop",
    label: "路灯",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createProp(ctx.scene, inst),
  },
  {
    type: "prop_bin",
    category: "prop",
    label: "垃圾桶",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createProp(ctx.scene, inst),
  },
  {
    type: "prop_bench",
    category: "prop",
    label: "长椅",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createProp(ctx.scene, inst),
  },
  {
    type: "spawn_player",
    category: "logic",
    label: "出生点",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createLogic(ctx.scene, inst),
  },
  {
    type: "trigger_box",
    category: "logic",
    label: "触发盒",
    footprint: { w: 1, d: 1 },
    create: (ctx, inst) => createLogic(ctx.scene, inst),
  },
];

const byType = new Map<CatalogTypeId, CatalogEntry>(
  entries.map((e) => [e.type, e]),
);

export function getCatalogEntry(type: CatalogTypeId): CatalogEntry {
  const entry = byType.get(type);
  if (!entry) {
    throw new Error(`Unknown catalog type: ${type}`);
  }
  return entry;
}

export function listCatalog(): readonly CatalogEntry[] {
  return entries;
}

/** Runtime check that registry is complete vs type list. */
export function assertRegistryComplete(): void {
  for (const t of entries.map((e) => e.type)) {
    if (!hasType(t)) {
      throw new Error(`Registry entry missing from CATALOG_TYPE_IDS: ${t}`);
    }
  }
  if (entries.length !== new Set(entries.map((e) => e.type)).size) {
    throw new Error("Duplicate catalog type in registry");
  }
}
