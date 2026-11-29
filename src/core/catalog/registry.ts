import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { CatalogTypeId, EntityInstance } from "../scene/types";
import { createRoad } from "../factory/roads";
import { createGround } from "../factory/ground";
import { createBuilding } from "../factory/buildings";
import { createProp } from "../factory/props";
import { createLogic } from "../factory/logic";
import { createModelComposite } from "../factory/composite";
import type { ModelDef } from "../models/types";
import type { Connections, EntityLayer, ParamDef } from "./types";

export { hasCatalogType, listCatalogTypeIds, rotateConnections } from "./types";
export type { Connections, EntityLayer, ParamDef } from "./types";
export { pickRoadType } from "./autoTile";
export type { ConnMask, RoadPick } from "./autoTile";

export type FactoryContext = {
  scene: Scene;
  /** Embedded ModelDefs (SceneJSON.models) — only `model_ref` consumes it. */
  models?: ReadonlyMap<string, ModelDef>;
};

export type CatalogEntry = {
  type: CatalogTypeId;
  category: "road" | "ground" | "building" | "prop" | "logic" | "model";
  label: string;
  /** Occupies one grid cell in v0. */
  footprint: { w: 1; d: 1 };
  /** base: at most one per cell; overlay: coexists with base (props, logic). */
  layer: EntityLayer;
  /** Local-space road interfaces; roads only. */
  connections?: Connections;
  /** Editor-editable whitelisted params; drives the Inspector form. */
  paramDefs?: readonly ParamDef[];
  create: (ctx: FactoryContext, instance: EntityInstance) => AbstractMesh;
};

const entries: CatalogEntry[] = [
  {
    type: "road_straight",
    category: "road",
    label: "直线道路",
    footprint: { w: 1, d: 1 },
    layer: "base",
    connections: { n: true, e: false, s: true, w: false },
    paramDefs: [
      {
        key: "marking",
        label: "标线",
        type: "enum",
        options: ["none", "dashed", "solid"],
        default: "dashed",
      },
    ],
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "road_corner",
    category: "road",
    label: "转角道路",
    footprint: { w: 1, d: 1 },
    layer: "base",
    connections: { n: true, e: false, s: false, w: true },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "road_t",
    category: "road",
    label: "T 字路口",
    footprint: { w: 1, d: 1 },
    layer: "base",
    connections: { n: true, e: true, s: false, w: true },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "road_cross",
    category: "road",
    label: "十字路口",
    footprint: { w: 1, d: 1 },
    layer: "base",
    connections: { n: true, e: true, s: true, w: true },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "road_end",
    category: "road",
    label: "尽端路",
    footprint: { w: 1, d: 1 },
    layer: "base",
    connections: { n: true, e: false, s: false, w: false },
    create: (ctx, inst) => createRoad(ctx.scene, inst),
  },
  {
    type: "ground_grass",
    category: "ground",
    label: "草地",
    footprint: { w: 1, d: 1 },
    layer: "base",
    create: (ctx, inst) => createGround(ctx.scene, inst),
  },
  {
    type: "ground_plaza",
    category: "ground",
    label: "广场",
    footprint: { w: 1, d: 1 },
    layer: "base",
    create: (ctx, inst) => createGround(ctx.scene, inst),
  },
  {
    type: "bldg_1f",
    category: "building",
    label: "一层建筑",
    footprint: { w: 1, d: 1 },
    layer: "base",
    paramDefs: [
      {
        key: "facade",
        label: "立面",
        type: "enum",
        options: ["concrete", "brick", "plaster"],
        default: "concrete",
      },
    ],
    create: (ctx, inst) => createBuilding(ctx.scene, inst),
  },
  {
    type: "bldg_2f",
    category: "building",
    label: "两层建筑",
    footprint: { w: 1, d: 1 },
    layer: "base",
    paramDefs: [
      {
        key: "facade",
        label: "立面",
        type: "enum",
        options: ["concrete", "brick", "plaster"],
        default: "concrete",
      },
    ],
    create: (ctx, inst) => createBuilding(ctx.scene, inst),
  },
  {
    type: "bldg_3f",
    category: "building",
    label: "三层建筑",
    footprint: { w: 1, d: 1 },
    layer: "base",
    paramDefs: [
      {
        key: "facade",
        label: "立面",
        type: "enum",
        options: ["concrete", "brick", "plaster"],
        default: "concrete",
      },
    ],
    create: (ctx, inst) => createBuilding(ctx.scene, inst),
  },
  {
    type: "prop_streetlight",
    category: "prop",
    label: "路灯",
    footprint: { w: 1, d: 1 },
    layer: "overlay",
    paramDefs: [
      { key: "lit", label: "点亮", type: "boolean", default: true },
    ],
    create: (ctx, inst) => createProp(ctx.scene, inst),
  },
  {
    type: "prop_bin",
    category: "prop",
    label: "垃圾桶",
    footprint: { w: 1, d: 1 },
    layer: "overlay",
    create: (ctx, inst) => createProp(ctx.scene, inst),
  },
  {
    type: "prop_bench",
    category: "prop",
    label: "长椅",
    footprint: { w: 1, d: 1 },
    layer: "overlay",
    create: (ctx, inst) => createProp(ctx.scene, inst),
  },
  {
    type: "spawn_player",
    category: "logic",
    label: "出生点",
    footprint: { w: 1, d: 1 },
    layer: "overlay",
    create: (ctx, inst) => createLogic(ctx.scene, inst),
  },
  {
    type: "trigger_box",
    category: "logic",
    label: "触发盒",
    footprint: { w: 1, d: 1 },
    layer: "overlay",
    paramDefs: [
      { key: "action", label: "触发行为", type: "string", default: "", maxLength: 128 },
    ],
    create: (ctx, inst) => createLogic(ctx.scene, inst),
  },
  {
    // Parametric model from the model editor. The static layer here is a
    // fallback only — validate.ts and the palette resolve the effective
    // layer from the referenced ModelDef (`params.model` → def.layer).
    type: "model_ref",
    category: "model",
    label: "自定义模型",
    footprint: { w: 1, d: 1 },
    layer: "base",
    paramDefs: [
      { key: "model", label: "模型 id", type: "string", default: "", maxLength: 64 },
    ],
    create: (ctx, inst) => createModelComposite(ctx, inst),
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
