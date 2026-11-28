/**
 * Headless schema + catalog smoke test (no WebGL).
 * Run: npm run test:schema
 * Not part of `tsc` app typecheck (Node APIs); executed by tsx.
 */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { safeParseSceneJSON } from "../src/core/scene/schema";
import {
  hasCatalogType,
  listCatalogTypeIds,
} from "../src/core/catalog/types";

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

if (failed > 0) {
  console.error(`\n${failed} assertion(s) failed`);
  throw new Error(`${failed} schema assertion(s) failed`);
}
console.log("\nAll schema tests passed.");
