/**
 * Parametric model recipes (CLAUDE.md §模型编辑器). A ModelDef is intent
 * data: parts reference primitives + parameter bindings; geometry is
 * evaluated at factory time. Never store vertex buffers here (repo red
 * line) — these recipes stay small, diffable, and AI-generatable.
 *
 * Coordinate convention: the model origin sits at the footprint center on
 * the ground (y=0), parts are positioned in meters, +Y is up. On a map the
 * whole evaluated model is spawned at the cell center with the entity rotY.
 */

export const MODEL_SCHEMA_VERSION = 1 as const;

export type Vec2 = [number, number];
export type Vec3Tuple = [number, number, number];

/**
 * A numeric field: either a constant or a parameter binding resolving to
 * `param * mult + add` (mult/add default to 1/0). Bindings may only
 * reference params declared on the same ModelDef (validated in validate.ts).
 */
export type NumOrBinding = number | { param: string; mult?: number; add?: number };

type PartBase = {
  /** Part-unique id inside the ModelDef (list keys, selection, gizmo target). */
  id: string;
  /** Local position in meters. All primitives are CENTER-anchored at pos. */
  pos: Vec3Tuple;
  /** Euler rotation in degrees, XYZ order. */
  rot?: Vec3Tuple;
  /** Stylized flat color, "#rrggbb". */
  color: string;
  /** Conditional visibility driven by an enum/boolean/number param. */
  visibleIf?: { param: string; equals: number | boolean | string };
};

export type ModelPart =
  | (PartBase & { kind: "box"; size: [NumOrBinding, NumOrBinding, NumOrBinding] })
  | (PartBase & {
      kind: "cylinder";
      diameter: NumOrBinding;
      /** Defaults to `diameter` (plain cylinder); smaller → truncated cone. */
      diameterTop?: NumOrBinding;
      height: NumOrBinding;
      tess?: number;
    })
  | (PartBase & { kind: "cone"; diameter: NumOrBinding; height: NumOrBinding; tess?: number })
  | (PartBase & { kind: "sphere"; diameter: NumOrBinding })
  | (PartBase & {
      kind: "extrude";
      /** Closed 2D contour in the local XZ plane (meters), 3–32 points. */
      profile: Vec2[];
      /** Extrusion thickness along local Y. */
      depth: NumOrBinding;
    });

export type ModelParamDef =
  | {
      key: string;
      label: string;
      type: "number";
      min: number;
      max: number;
      step: number;
      default: number;
    }
  | { key: string; label: string; type: "enum"; options: readonly string[]; default: string }
  | { key: string; label: string; type: "boolean"; default: boolean };

export type ModelLayer = "base" | "overlay";
export type ModelCategory = "building" | "prop" | "nature" | "custom";

export type ModelDef = {
  schema: typeof MODEL_SCHEMA_VERSION;
  id: string;
  title: string;
  /** Effective entity layer on the map: base owns the cell, overlay coexists. */
  layer: ModelLayer;
  /** Palette grouping on the map editor. */
  category: ModelCategory;
  /** Declared parameters; instances may override via their params. */
  params?: ModelParamDef[];
  parts: ModelPart[];
};
