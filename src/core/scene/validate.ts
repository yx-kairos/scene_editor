import { getCatalogEntry, rotateConnections } from "../catalog/registry";
import type { Connections } from "../catalog/types";
import { safeParseSceneJSON } from "./schema";
import type { RotY } from "./types";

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
    | "road-mismatch";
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

  const scene = parsed.data;

  // One base part per cell (road/ground/building); overlays may coexist.
  // Hand-written or AI JSON bypasses the editor's same-cell replacement,
  // so the contract enforces the invariant here.
  const baseByCell = new Map<string, typeof scene.entities[number]>();
  for (const e of scene.entities) {
    if (getCatalogEntry(e.type).layer !== "base") continue;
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
