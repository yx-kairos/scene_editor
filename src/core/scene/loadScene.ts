import type { Scene } from "@babylonjs/core/scene";
import { getCatalogEntry } from "../catalog/registry";
import { buildModelMap } from "../models/evaluate";
import { parseSceneJSON } from "./schema";
import type { EntityInstance, SceneJSON } from "./types";

/**
 * The reference map-format consumer: validate JSON, then instantiate every
 * entity via the catalog registry. This is what a game loading a map does.
 * Throws on schema failure (unknown type, duplicate ids) and when a
 * `model_ref` entity references a ModelDef missing from `data.models`.
 */
export function loadSceneFromData(scene: Scene, data: unknown): SceneJSON {
  const sceneData = parseSceneJSON(data) as SceneJSON;
  const models = buildModelMap(sceneData.models);
  for (const entity of sceneData.entities) {
    const entry = getCatalogEntry(entity.type);
    entry.create({ scene, models }, entity as EntityInstance);
  }
  return sceneData;
}
