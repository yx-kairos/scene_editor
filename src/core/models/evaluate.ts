/**
 * Pure ModelDef evaluation: bindings + defaults + instance overrides →
 * concrete geometry description. No Babylon here, so headless tests and
 * validateMap can exercise the exact math the composite factory uses.
 */
import type {
  ModelDef,
  ModelPart,
  NumOrBinding,
  Vec2,
  Vec3Tuple,
} from "./types";

type EvaluatedBase = {
  id: string;
  pos: Vec3Tuple;
  rot: Vec3Tuple;
  color: string;
};

/** A part after parameter resolution — everything numeric is concrete. */
export type EvaluatedPart =
  | (EvaluatedBase & { kind: "box"; size: Vec3Tuple })
  | (EvaluatedBase & {
      kind: "cylinder";
      diameter: number;
      diameterTop: number;
      height: number;
      tess: number;
    })
  | (EvaluatedBase & { kind: "cone"; diameter: number; height: number; tess: number })
  | (EvaluatedBase & { kind: "sphere"; diameter: number })
  | (EvaluatedBase & { kind: "extrude"; profile: Vec2[]; depth: number });

/** Instance-level parameter values (already schema-validated primitives). */
export type ModelParamValues = Record<string, number | boolean | string | undefined>;

const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

/** Merge declared defaults with instance overrides; numbers are clamped. */
function resolveParams(
  def: ModelDef,
  overrides: ModelParamValues | undefined,
): Record<string, number | boolean | string> {
  const values: Record<string, number | boolean | string> = {};
  for (const p of def.params ?? []) {
    const raw = overrides?.[p.key];
    if (p.type === "number") {
      const n = typeof raw === "number" && Number.isFinite(raw) ? raw : p.default;
      values[p.key] = clamp(n, p.min, p.max);
    } else if (p.type === "boolean") {
      values[p.key] = typeof raw === "boolean" ? raw : p.default;
    } else {
      values[p.key] = typeof raw === "string" && p.options.includes(raw) ? raw : p.default;
    }
  }
  return values;
}

function resolveNum(value: NumOrBinding, params: Record<string, number | boolean | string>): number {
  if (typeof value === "number") return value;
  const raw = params[value.param];
  const base = typeof raw === "number" ? raw : Number.NaN;
  if (!Number.isFinite(base)) {
    throw new Error(`参数绑定引用了非数值参数: ${value.param}`);
  }
  return base * (value.mult ?? 1) + (value.add ?? 0);
}

function resolveVec3(
  value: Vec3Tuple | undefined,
  params: Record<string, number | boolean | string>,
): Vec3Tuple | undefined {
  if (!value) return undefined;
  return [resolveNum(value[0], params), resolveNum(value[1], params), resolveNum(value[2], params)];
}

function resolveNum3(
  value: [NumOrBinding, NumOrBinding, NumOrBinding],
  params: Record<string, number | boolean | string>,
): Vec3Tuple {
  return [resolveNum(value[0], params), resolveNum(value[1], params), resolveNum(value[2], params)];
}

function visible(part: ModelPart, params: Record<string, number | boolean | string>): boolean {
  if (!part.visibleIf) return true;
  return params[part.visibleIf.param] === part.visibleIf.equals;
}

/**
 * Evaluate a ModelDef into concrete parts (defaults ← instance overrides).
 * Throws with a readable message when a binding references an undeclared
 * or non-numeric parameter — validateMap turns that into a `model-eval`
 * issue so broken recipes never reach the factory silently.
 */
export function evaluateModelDef(
  def: ModelDef,
  overrides?: ModelParamValues,
): EvaluatedPart[] {
  const params = resolveParams(def, overrides);
  const out: EvaluatedPart[] = [];
  for (const part of def.parts) {
    if (!visible(part, params)) continue;
    const rot = resolveVec3(part.rot, params) ?? [0, 0, 0];
    switch (part.kind) {
      case "box": {
        out.push({ id: part.id, kind: part.kind, pos: part.pos, rot, color: part.color, size: resolveNum3(part.size, params) });
        break;
      }
      case "cylinder": {
        const diameter = resolveNum(part.diameter, params);
        const height = resolveNum(part.height, params);
        const diameterTop = part.diameterTop !== undefined ? resolveNum(part.diameterTop, params) : diameter;
        out.push({
          id: part.id, kind: part.kind, pos: part.pos, rot, color: part.color,
          diameter, diameterTop, height, tess: part.tess ?? 12,
        });
        break;
      }
      case "cone": {
        out.push({
          id: part.id, kind: part.kind, pos: part.pos, rot, color: part.color,
          diameter: resolveNum(part.diameter, params),
          height: resolveNum(part.height, params),
          tess: part.tess ?? 12,
        });
        break;
      }
      case "sphere": {
        out.push({
          id: part.id, kind: part.kind, pos: part.pos, rot, color: part.color,
          diameter: resolveNum(part.diameter, params),
        });
        break;
      }
      case "extrude": {
        out.push({
          id: part.id, kind: part.kind, pos: part.pos, rot, color: part.color,
          profile: part.profile.map((p) => [p[0], p[1]] as Vec2),
          depth: resolveNum(part.depth, params),
        });
        break;
      }
    }
  }
  return out;
}

/** Index embedded ModelDefs by id for factory lookups (later defs win). */
export function buildModelMap(
  defs?: readonly ModelDef[] | undefined,
): ReadonlyMap<string, ModelDef> {
  const map = new Map<string, ModelDef>();
  for (const def of defs ?? []) map.set(def.id, def);
  return map;
}
