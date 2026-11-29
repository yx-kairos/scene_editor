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
import { getCatalogEntry } from "../src/core/catalog/registry";
import {
  hasCatalogType,
  listCatalogTypeIds,
  rotateConnections,
} from "../src/core/catalog/types";
import type { Connections } from "../src/core/catalog/types";
import { pickRoadType } from "../src/core/catalog/autoTile";
import type { RotY } from "../src/core/scene/types";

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

if (failed > 0) {
  console.error(`\n${failed} assertion(s) failed`);
  throw new Error(`${failed} schema assertion(s) failed`);
}
console.log("\nAll schema tests passed.");

