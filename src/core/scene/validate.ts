import { getCatalogEntry, rotateConnections } from "../catalog/registry";
import type { Connections } from "../catalog/types";
import { buildModelMap, evaluateModelDef } from "../models/evaluate";
import { safeParseSceneJSON } from "./schema";
import type { EntityInstance, RotY, SceneJSON } from "./types";

/**
 * Executable format contract for map producers (humans or AI pipelines).
 * Schema alone cannot catch spatial mistakes — road interfaces that point
 * into nothing, or mismatched junctions. Everything a generated map must
 * satisfy before a game will render it coherently lives here.
 */

export type ValidationIssue = {
  code:
    | "schema"
    | "cell-overlap"
    | "road-void-interface"
    | "road-mismatch"
    | "model-missing"
    | "model-param-unknown"
    | "model-eval";
  message: string;
  entityId?: string;
};

export type ValidationResult = {
  ok: boolean;
  issues: ValidationIssue[];
};

const NEIGHBOR: Record<
  "n" | "e" | "s" | "w",
  { dx: number; dz: number; opposite: keyof Connections }
> = {
  n: { dx: 0, dz: -1, opposite: "s" },
  e: { dx: 1, dz: 0, opposite: "w" },
  s: { dx: 0, dz: 1, opposite: "n" },
  w: { dx: -1, dz: 0, opposite: "e" },
};

export function validateMap(raw: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];

  const parsed = safeParseSceneJSON(raw);
  if (!parsed.success) {
    for (const problem of parsed.error.issues) {
      issues.push({
        code: "schema",
        message: `${problem.path.join(".")}: ${problem.message}`,
      });
    }
    return { ok: false, issues };
  }

  // Zod-inferred scene → hand-written types (repo-wide dual-source cast).
  const scene = parsed.data as unknown as SceneJSON;
  const models = scene.models ?? [];
  const modelById = buildModelMap(models);

  /** model_ref resolves its layer from the referenced ModelDef (fallback base). */
  const layerOf = (e: EntityInstance): "base" | "overlay" => {
    if (e.type !== "model_ref") return getCatalogEntry(e.type).layer;
    const modelId = e.params?.model;
    return (modelId ? modelById.get(modelId)?.layer : undefined) ?? "base";
  };

  // One base part per cell (road/ground/building/model); overlays may
  // coexist. Hand-written or AI JSON bypasses the editor's same-cell
  // replacement, so the contract enforces the invariant here.
  const baseByCell = new Map<string, typeof scene.entities[number]>();
  for (const e of scene.entities) {
    if (layerOf(e) !== "base") continue;
    const key = `${e.gx},${e.gz}`;
    const prev = baseByCell.get(key);
    if (prev) {
      issues.push({
        code: "cell-overlap",
        message: `cell (${e.gx},${e.gz}) has multiple base parts: "${prev.id}" (${prev.type}) and "${e.id}" (${e.type})`,
        entityId: e.id,
      });
    } else {
      baseByCell.set(key, e);
    }
  }

  // Road interface connectivity: every interface must meet a matching one.
  // Only road_end may point into void (a deliberate dead end).
  const roads = scene.entities.filter((e) => e.type.startsWith("road_"));
  const byCell = new Map<string, (typeof roads)[number]>();
  for (const r of roads) {
    byCell.set(`${r.gx},${r.gz}`, r);
  }

  for (const r of roads) {
    const local = getCatalogEntry(r.type).connections;
    if (!local) continue;
    const world = rotateConnections(local, r.rotY as RotY);
    for (const dir of Object.keys(NEIGHBOR) as Array<keyof typeof NEIGHBOR>) {
      if (!world[dir]) continue;
      const { dx, dz, opposite } = NEIGHBOR[dir];
      const neighbor = byCell.get(`${r.gx + dx},${r.gz + dz}`);
      if (!neighbor) {
        if (r.type !== "road_end") {
          issues.push({
            code: "road-void-interface",
            message: `${r.type} "${r.id}" at (${r.gx},${r.gz}) has a ${dir} interface reaching an empty cell; only road_end may dead-end`,
            entityId: r.id,
          });
        }
        continue;
      }
      const nLocal = getCatalogEntry(neighbor.type).connections;
      if (!nLocal) continue;
      const nWorld = rotateConnections(nLocal, neighbor.rotY as RotY);
      if (!nWorld[opposite]) {
        issues.push({
          code: "road-mismatch",
          message: `${r.type} "${r.id}" ${dir} interface does not match ${neighbor.type} "${neighbor.id}" (${opposite} missing)`,
          entityId: r.id,
        });
      }
    }
  }

  // model_ref integrity: referenced recipe must be embedded, instance
  // params must be declared by that recipe, and every embedded recipe
  // must evaluate (bindings resolve, no undeclared/NaN references).
  for (const e of scene.entities) {
    if (e.type !== "model_ref") continue;
    const params = e.params;
    const modelId = params?.model;
    if (!modelId) {
      issues.push({
        code: "model-missing",
        message: `model_ref "${e.id}" 缺少 params.model`,
        entityId: e.id,
      });
      continue;
    }
    const def = modelById.get(modelId);
    if (!def) {
      issues.push({
        code: "model-missing",
        message: `model_ref "${e.id}" 引用的模型未内嵌: ${modelId}（地图 JSON 需包含 models 配方）`,
        entityId: e.id,
      });
      continue;
    }
    const declared = new Set((def.params ?? []).map((p) => p.key));
    for (const key of Object.keys(params ?? {})) {
      if (key !== "model" && !declared.has(key)) {
        issues.push({
          code: "model-param-unknown",
          message: `model_ref "${e.id}" 的参数 "${key}" 未在模型 ${modelId} 中声明`,
          entityId: e.id,
        });
      }
    }
  }
  for (const def of models) {
    try {
      evaluateModelDef(def);
    } catch (err) {
      issues.push({
        code: "model-eval",
        message: `模型 ${def.id} 求值失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return { ok: issues.length === 0, issues };
}

/** Throwing variant for load paths that just want pass/fail. */
export function validateMapOrThrow(raw: unknown): unknown {
  const result = validateMap(raw);
  if (!result.ok) {
    throw new Error(
      `地图校验失败 (${result.issues.length} 处):\n` +
        result.issues.map((i) => `- [${i.code}] ${i.message}`).join("\n"),
    );
  }
  return raw;
}
