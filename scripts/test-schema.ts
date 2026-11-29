/**
 * Headless schema + catalog smoke test (no WebGL).
 * Run: npm run test:schema
 * Not part of `tsc` app typecheck (Node APIs); executed by tsx.
 */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { safeParseSceneJSON } from "../src/core/scene/schema";
import { validateMap } from "../src/core/scene/validate";
import { retileRoadNeighborsOf } from "../src/core/scene/retile";
import type { RoadTilerHost } from "../src/core/scene/retile";
import { evaluateModelDef } from "../src/core/models/evaluate";
import type { ModelDef } from "../src/core/models/types";
import { sceneToPrettyJSON } from "../src/core/scene/exportScene";
import { getCatalogEntry } from "../src/core/catalog/registry";
import {
  hasCatalogType,
  listCatalogTypeIds,
  rotateConnections,
} from "../src/core/catalog/types";
import type { Connections } from "../src/core/catalog/types";
import { pickRoadType } from "../src/core/catalog/autoTile";
import type { CatalogTypeId, EntityInstance, RotY } from "../src/core/scene/types";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(__dirname, "../fixtures/demo_block.json");
const raw = JSON.parse(readFileSync(fixturePath, "utf8")) as unknown;

let failed = 0;

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    console.error("FAIL:", msg);
    failed += 1;
  } else {
    console.log("ok:", msg);
  }
}

const parsed = safeParseSceneJSON(raw);
assert(parsed.success, "demo_block.json passes Zod");
if (parsed.success) {
  assert(parsed.data.entities.length > 0, "has entities");
  assert(parsed.data.grid === 16, "grid is 16");
  for (const e of parsed.data.entities) {
    assert(hasCatalogType(e.type), `catalog has ${e.type}`);
  }
  const ids = new Set(parsed.data.entities.map((e) => e.id));
  assert(ids.size === parsed.data.entities.length, "entity ids unique");
}

assert(listCatalogTypeIds().length >= 15, "catalog lists v0 types");

const badParams = {
  schema: 1,
  id: "x",
  title: "x",
  grid: 16,
  entities: [
    {
      id: "e1",
      type: "road_straight",
      gx: 0,
      gz: 0,
      rotY: 0,
      params: { marking: "dashed", hacker: true },
    },
  ],
};
const bad = safeParseSceneJSON(badParams);
assert(!bad.success, "rejects unknown params keys");

const badRot = {
  schema: 1,
  id: "x",
  title: "x",
  grid: 16,
  entities: [{ id: "e1", type: "road_straight", gx: 0, gz: 0, rotY: 45 }],
};
assert(!safeParseSceneJSON(badRot).success, "rejects non-90° rotY");

const dupId = {
  schema: 1,
  id: "x",
  title: "x",
  grid: 16,
  entities: [
    { id: "e1", type: "road_straight", gx: 0, gz: 0, rotY: 0 },
    { id: "e1", type: "road_corner", gx: 1, gz: 0, rotY: 0 },
  ],
};
assert(!safeParseSceneJSON(dupId).success, "rejects duplicate entity ids");

// --- Road network connectivity: every interface must meet a matching one ---

if (parsed.success) {
  // The bundled fixture must pass the full map validator.
  const fixtureCheck = validateMap(raw);
  assert(fixtureCheck.ok, `validateMap(demo_block) clean: ${fixtureCheck.issues.map((i) => i.message).join("; ") || "no issues"}`);

  // A straight road pointing into an empty cell must be rejected.
  const voidCheck = validateMap({
    schema: 1,
    id: "x",
    title: "x",
    grid: 16,
    entities: [{ id: "e1", type: "road_straight", gx: 0, gz: 0, rotY: 0 }],
  });
  assert(!voidCheck.ok, "validateMap rejects road interface reaching void");
  assert(
    voidCheck.issues.some((i) => i.code === "road-void-interface"),
    "void-interface issue reported with code",
  );

  // Two adjacent roads that do not reciprocate must be rejected.
  const mismatchCheck = validateMap({
    schema: 1,
    id: "x",
    title: "x",
    grid: 16,
    entities: [
      { id: "a", type: "road_straight", gx: 0, gz: 0, rotY: 90 },
      { id: "b", type: "road_straight", gx: 1, gz: 0, rotY: 0 },
    ],
  });
  assert(!mismatchCheck.ok, "validateMap rejects non-reciprocating junction");
  assert(
    mismatchCheck.issues.some((i) => i.code === "road-mismatch"),
    "mismatch issue reported with code",
  );

  // Two properly connected ends are fine.
  const pairCheck = validateMap({
    schema: 1,
    id: "x",
    title: "x",
    grid: 16,
    entities: [
      { id: "a", type: "road_end", gx: 0, gz: 0, rotY: 0 },
      { id: "b", type: "road_end", gx: 0, gz: 1, rotY: 180 },
    ],
  });
  assert(pairCheck.ok, `validateMap accepts connected end pair: ${pairCheck.issues.map((i) => i.message).join("; ") || "no issues"}`);

  // Two base parts in one cell must be rejected (cell-overlap).
  const overlapCheck = validateMap({
    schema: 1,
    id: "x",
    title: "x",
    grid: 16,
    entities: [
      { id: "g", type: "ground_grass", gx: 0, gz: 0, rotY: 0 },
      { id: "b", type: "bldg_1f", gx: 0, gz: 0, rotY: 0 },
    ],
  });
  assert(!overlapCheck.ok, "validateMap rejects two base parts in one cell");
  assert(
    overlapCheck.issues.some((i) => i.code === "cell-overlap"),
    "cell-overlap issue reported with code",
  );

  // An overlay on top of a base part is fine (props/logic coexist).
  const overlayCheck = validateMap({
    schema: 1,
    id: "x",
    title: "x",
    grid: 16,
    entities: [
      { id: "b", type: "bldg_1f", gx: 0, gz: 0, rotY: 0 },
      { id: "l", type: "prop_streetlight", gx: 0, gz: 0, rotY: 0 },
      { id: "s", type: "spawn_player", gx: 0, gz: 0, rotY: 0 },
    ],
  });
  assert(overlayCheck.ok, `validateMap accepts overlays stacked on base: ${overlayCheck.issues.map((i) => i.message).join("; ") || "no issues"}`);
}

// --- Delete-retiling (scene/retile.ts) — the §15.4 contract -----------------

class StubRoads implements RoadTilerHost {
  roads = new Map<string, EntityInstance>();
  changeCalls = 0;
  constructor(list: EntityInstance[]) {
    for (const r of list) this.roads.set(r.id, { ...r });
  }
  getRoadAt(gx: number, gz: number): EntityInstance | undefined {
    for (const r of this.roads.values()) {
      if (r.gx === gx && r.gz === gz) return r;
    }
    return undefined;
  }
  changeType(id: string, type: CatalogTypeId, rotY: RotY): void {
    const r = this.roads.get(id);
    if (!r) return;
    this.changeCalls += 1;
    r.type = type;
    r.rotY = rotY;
  }
  toEntities(): EntityInstance[] {
    return [...this.roads.values()];
  }
}

function road(gx: number, gz: number, type: CatalogTypeId, rotY: RotY): EntityInstance {
  return { id: `r_${gx}_${gz}`, type, gx, gz, rotY };
}

{
  // Isolated fragment: deleting the middle of a 3-straight line shrinks both
  // ends into road_end stubs pointing INTO the gap (prefer = deleted cell).
  const host = new StubRoads([
    road(0, 0, "road_straight", 90),
    road(1, 0, "road_straight", 90),
    road(2, 0, "road_straight", 90),
  ]);
  host.roads.delete("r_1_0");
  retileRoadNeighborsOf(host, 1, 0);
  const left = host.getRoadAt(0, 0);
  const right = host.getRoadAt(2, 0);
  assert(
    left?.type === "road_end" && left.rotY === 270,
    `west stub becomes road_end facing east (got ${left?.type} rotY=${left?.rotY})`,
  );
  assert(
    right?.type === "road_end" && right.rotY === 90,
    `east stub becomes road_end facing west (got ${right?.type} rotY=${right?.rotY})`,
  );
  const legality = validateMap({
    schema: 1,
    id: "x",
    title: "x",
    grid: 16,
    entities: host.toEntities(),
  });
  assert(legality.ok, `retiled stubs pass validateMap: ${legality.issues.map((i) => i.message).join("; ") || "clean"}`);

  // Capped cross (valid network): deleting the center shrinks the four
  // straight arms into road_ends still connected to their outer caps.
  const cross = new StubRoads([
    road(-2, 0, "road_end", 270),
    road(-1, 0, "road_straight", 90),
    road(0, 0, "road_cross", 0),
    road(1, 0, "road_straight", 90),
    road(2, 0, "road_end", 90),
    road(0, -2, "road_end", 180),
    road(0, -1, "road_straight", 0),
    road(0, 1, "road_straight", 0),
    road(0, 2, "road_end", 0),
  ]);
  cross.roads.delete("r_0_0");
  retileRoadNeighborsOf(cross, 0, 0);
  for (const [id, wantRotY] of [
    ["r_-1_0", 90],
    ["r_1_0", 270],
    ["r_0_-1", 0],
    ["r_0_1", 180],
  ] as const) {
    const r = cross.roads.get(id);
    assert(
      r?.type === "road_end" && r.rotY === wantRotY,
      `cross arm ${id} shrinks to road_end rotY=${wantRotY} (got ${r?.type} rotY=${r?.rotY})`,
    );
  }
  for (const capId of ["r_-2_0", "r_2_0", "r_0_-2", "r_0_2"]) {
    const cap = cross.roads.get(capId);
    assert(cap?.type === "road_end", `cap ${capId} untouched (${cap?.type})`);
  }
  const crossLegality = validateMap({
    schema: 1,
    id: "x",
    title: "x",
    grid: 16,
    entities: cross.toEntities(),
  });
  assert(crossLegality.ok, `retiled cross passes validateMap: ${crossLegality.issues.map((i) => i.message).join("; ") || "clean"}`);

  // Fully intact valid networks must be a retile no-op (zero changeType calls).
  const intact = new StubRoads([
    road(0, 0, "road_end", 270),
    road(1, 0, "road_straight", 90),
    road(2, 0, "road_straight", 90),
    road(3, 0, "road_end", 90),
    road(1, 2, "road_t", 180),
    road(0, 2, "road_end", 270),
    road(2, 2, "road_end", 90),
    road(1, 3, "road_end", 0),
  ]);
  retileRoadNeighborsOf(intact, 1, 0);
  retileRoadNeighborsOf(intact, 2, 0);
  retileRoadNeighborsOf(intact, 1, 2);
  assert(intact.changeCalls === 0, `intact network retiling is a no-op (${intact.changeCalls} calls)`);
}

{
  // Replace-path retiling (§15.4 known edge, now fixed): a palette road
  // replacing the cross in a capped cross — neighbors re-tile against the
  // NEW part. E/W arms keep their straights (the new straight connects),
  // N/S arms shrink to cap stubs; result stays a legal map.
  const replaced = new StubRoads([
    road(-2, 0, "road_end", 270),
    road(-1, 0, "road_straight", 90),
    road(0, 0, "road_cross", 0),
    road(1, 0, "road_straight", 90),
    road(2, 0, "road_end", 90),
    road(0, -2, "road_end", 180),
    road(0, -1, "road_straight", 0),
    road(0, 1, "road_straight", 0),
    road(0, 2, "road_end", 0),
  ]);
  replaced.roads.delete("r_0_0");
  replaced.roads.set("r_0_0", road(0, 0, "road_straight", 90));
  retileRoadNeighborsOf(replaced, 0, 0);
  const north = replaced.roads.get("r_0_-1");
  const south = replaced.roads.get("r_0_1");
  const west = replaced.roads.get("r_-1_0");
  const east = replaced.roads.get("r_1_0");
  assert(
    north?.type === "road_end" && north.rotY === 0,
    `north arm shrinks to road_end facing its cap (got ${north?.type} rotY=${north?.rotY})`,
  );
  assert(
    south?.type === "road_end" && south.rotY === 180,
    `south arm shrinks to road_end facing its cap (got ${south?.type} rotY=${south?.rotY})`,
  );
  assert(
    west?.type === "road_straight" && west.rotY === 90 && east?.type === "road_straight" && east.rotY === 90,
    `E/W arms keep their straights beside the new road`,
  );
  assert(replaced.changeCalls === 2, `replace retile touches exactly the 2 orphaned arms (${replaced.changeCalls})`);
  const replacedLegality = validateMap({
    schema: 1,
    id: "x",
    title: "x",
    grid: 16,
    entities: replaced.toEntities(),
  });
  assert(replacedLegality.ok, `replaced network passes validateMap: ${replacedLegality.issues.map((i) => i.message).join("; ") || "clean"}`);
}

// --- Auto-tiling: every interface mask picks the right part + rotY ---

const ALL_MASKS: ReadonlyArray<Connections> = (() => {
  const out: Connections[] = [];
  for (let bits = 0; bits < 16; bits++) {
    out.push({
      n: (bits & 1) !== 0,
      e: (bits & 2) !== 0,
      s: (bits & 4) !== 0,
      w: (bits & 8) !== 0,
    });
  }
  return out;
})();

const armCount = (m: Connections): number =>
  Number(m.n) + Number(m.e) + Number(m.s) + Number(m.w);

for (let bits = 0; bits < 16; bits++) {
  const mask = ALL_MASKS[bits] as Connections;
  const picked = pickRoadType(mask);
  const arms = armCount(mask);
  const label = `mask n=${+mask.n} e=${+mask.e} s=${+mask.s} w=${+mask.w} (${arms} arms)`;
  if (arms === 0) {
    assert(picked === null, `${label} → empty mask picks nothing`);
    continue;
  }
  if (!picked) {
    assert(false, `${label} → no candidate (bug!)`);
    continue;
  }
  const wantType =
    arms === 1 ? "road_end"
      : arms === 2 && ((mask.n && mask.s) || (mask.e && mask.w)) ? "road_straight"
        : arms === 2 ? "road_corner"
          : arms === 3 ? "road_t"
            : "road_cross";
  assert(picked.type === wantType, `${label} → ${picked.type} (want ${wantType})`);
  // The picked part rotated by its rotY must reproduce the mask exactly.
  const local = getCatalogEntry(picked.type).connections as Connections;
  const world = rotateConnections(local, picked.rotY as RotY);
  assert(
    world.n === mask.n && world.e === mask.e && world.s === mask.s && world.w === mask.w,
    `${label} → rotY=${picked.rotY} reproduces the mask`,
  );
}

// --- Parametric models (model editor) — schema + evaluate + validateMap ----

const towerModel = {
  schema: 1,
  id: "demo_tower",
  title: "演示塔楼",
  layer: "base",
  category: "building",
  params: [
    { key: "floors", label: "层数", type: "number", min: 1, max: 5, step: 1, default: 3 },
    { key: "hasRoof", label: "带屋顶", type: "boolean", default: true },
  ],
  parts: [
    { id: "body", kind: "box", pos: [0, 5.25, 0], size: [12, { param: "floors", mult: 3.5 }, 12], color: "#c85a3a" },
    { id: "roof", kind: "cone", pos: [0, { param: "floors", mult: 3.5, add: 1.5 }, 0], diameter: 9, height: 3, color: "#3a4b57", visibleIf: { param: "hasRoof", equals: true } },
  ],
} as const;

{
  // Schema accepts a well-formed recipe embedded in a SceneJSON.
  const ok = safeParseSceneJSON({
    schema: 1, id: "x", title: "x", grid: 16,
    models: [towerModel],
    entities: [
      { id: "m1", type: "model_ref", gx: 0, gz: 0, rotY: 0, params: { model: "demo_tower", floors: 2 } },
    ],
  });
  assert(ok.success, `embedded ModelDef + model_ref parse: ${ok.success ? "" : ok.error.issues.map((i) => i.message).join("; ")}`);

  // Negative: bad model id charset.
  const badId = safeParseSceneJSON({
    schema: 1, id: "x", title: "x", grid: 16,
    models: [{ ...towerModel, id: "Bad-Id" }],
    entities: [],
  });
  assert(!badId.success, "model id charset is enforced");

  // Negative: unknown part kind.
  const badKind = safeParseSceneJSON({
    schema: 1, id: "x", title: "x", grid: 16,
    models: [{ ...towerModel, parts: [{ ...towerModel.parts[0], kind: "wedge" }] }],
    entities: [],
  });
  assert(!badKind.success, "unknown part kind is rejected");

  // Negative: model_ref with non-primitive extra params fails the union.
  const badParams = safeParseSceneJSON({
    schema: 1, id: "x", title: "x", grid: 16,
    models: [towerModel],
    entities: [
      { id: "m1", type: "model_ref", gx: 0, gz: 0, rotY: 0, params: { model: "demo_tower", floors: { deep: 1 } } },
    ],
  });
  assert(!badParams.success, "model_ref params reject non-primitive values");

  // evaluate: binding math + clamping + visibleIf.
  const def = towerModel as unknown as ModelDef;
  const defaults = evaluateModelDef(def);
  assert(defaults.length === 2, `default evaluation keeps both parts (${defaults.length})`);
  const body = defaults.find((p) => p.id === "body");
  assert(body?.kind === "box" && body.size[1] === 10.5, `floors binding default 3×3.5=10.5 (got ${body?.kind === "box" ? body.size[1] : "?"})`);
  const floors2 = evaluateModelDef(def, { floors: 2 });
  const f2 = floors2[0];
  assert(f2?.kind === "box" && f2.size[1] === 7, `instance override floors=2 → 7 (got ${f2?.kind === "box" ? f2.size[1] : "?"})`);
  const clamped = evaluateModelDef(def, { floors: 99 });
  const c0 = clamped[0];
  assert(c0?.kind === "box" && c0.size[1] === 17.5, `numeric override clamps to max 5 → 17.5 (got ${c0?.kind === "box" ? c0.size[1] : "?"})`);
  const noRoof = evaluateModelDef(def, { hasRoof: false });
  const nr0 = noRoof[0];
  assert(noRoof.length === 1 && nr0?.id === "body", `visibleIf=false drops the roof (${noRoof.length} parts)`);
  const floors4 = evaluateModelDef(def, { floors: 4 });
  const roof4 = floors4.find((p) => p.id === "roof");
  assert(roof4?.kind === "cone" && roof4.pos[1] === 15.5, `pos binding follows floors: 4×3.5+1.5=15.5 (got ${roof4?.kind === "cone" ? roof4.pos[1] : "?"})`);
}

{
  // validateMap: model-missing / param-unknown / effective layer.
  const missing = validateMap({
    schema: 1, id: "x", title: "x", grid: 16,
    entities: [{ id: "m1", type: "model_ref", gx: 0, gz: 0, rotY: 0, params: { model: "nope" } }],
  });
  assert(!missing.ok && missing.issues.some((i) => i.code === "model-missing"), "model_ref without embedded def → model-missing");

  const unknownParam = validateMap({
    schema: 1, id: "x", title: "x", grid: 16,
    models: [towerModel],
    entities: [{ id: "m1", type: "model_ref", gx: 0, gz: 0, rotY: 0, params: { model: "demo_tower", wat: 1 } }],
  });
  assert(!unknownParam.ok && unknownParam.issues.some((i) => i.code === "model-param-unknown"), "undeclared instance param → model-param-unknown");

  const legal = validateMap({
    schema: 1, id: "x", title: "x", grid: 16,
    models: [towerModel],
    entities: [
      // A self-contained dead-end (road_end may point at void) far from the model.
      { id: "r1", type: "road_end", gx: 5, gz: 0, rotY: 270 },
      { id: "m1", type: "model_ref", gx: 0, gz: 0, rotY: 0, params: { model: "demo_tower", floors: 4 } },
    ],
  });
  assert(legal.ok, `base-layer model on empty cell passes: ${legal.issues.map((i) => i.message).join("; ") || "clean"}`);

  const overlap = validateMap({
    schema: 1, id: "x", title: "x", grid: 16,
    models: [towerModel],
    entities: [
      { id: "g1", type: "ground_grass", gx: 0, gz: 0, rotY: 0 },
      { id: "m1", type: "model_ref", gx: 0, gz: 0, rotY: 0, params: { model: "demo_tower" } },
    ],
  });
  assert(!overlap.ok && overlap.issues.some((i) => i.code === "cell-overlap"), "base-layer model overlaps a base part");

  // Export round trip keeps the embedded recipes intact.
  const round = sceneToPrettyJSON({
    schema: 1, id: "x", title: "x", grid: 16,
    models: [towerModel as unknown as ModelDef],
    entities: [{ id: "m1", type: "model_ref", gx: 0, gz: 0, rotY: 0, params: { model: "demo_tower" } }],
  });
  const reparsed = safeParseSceneJSON(JSON.parse(round));
  assert(reparsed.success && (reparsed.data as { models?: unknown[] }).models?.length === 1, "sceneToPrettyJSON round-trips embedded models");
}

if (failed > 0) {
  console.error(`\n${failed} assertion(s) failed`);
  throw new Error(`${failed} schema assertion(s) failed`);
}
console.log("\nAll schema tests passed.");

