import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { getCatalogEntry } from "../catalog/registry";
import { parseSceneJSON } from "./schema";
import type { EntityInstance, SceneJSON } from "./types";

export type LoadResult = {
  sceneData: SceneJSON;
  meshes: AbstractMesh[];
  byEntityId: Map<string, AbstractMesh>;
};

/**
 * Validate JSON, then instantiate every entity via the catalog registry.
 * Throws on schema failure or unknown type (registry throws).
 */
export function loadSceneFromData(scene: Scene, data: unknown): LoadResult {
  const sceneData = parseSceneJSON(data) as SceneJSON;
  const meshes: AbstractMesh[] = [];
  const byEntityId = new Map<string, AbstractMesh>();

  const seen = new Set<string>();
  for (const entity of sceneData.entities) {
    if (seen.has(entity.id)) {
      throw new Error(`Duplicate entity id: ${entity.id}`);
    }
    seen.add(entity.id);

    const entry = getCatalogEntry(entity.type);
    const mesh = entry.create({ scene }, entity as EntityInstance);
    meshes.push(mesh);
    byEntityId.set(entity.id, mesh);
  }

  return { sceneData, meshes, byEntityId };
}
