import type { SceneJSON } from "./types";
import { parseSceneJSON } from "./schema";

/**
 * Round-trip helper: ensure an in-memory document still satisfies the schema
 * before upload / download. Does not read Babylon meshes (JSON is the source of truth).
 */
export function exportSceneJSON(data: SceneJSON): SceneJSON {
  return parseSceneJSON(data) as SceneJSON;
}

export function sceneToPrettyJSON(data: SceneJSON): string {
  return `${JSON.stringify(exportSceneJSON(data), null, 2)}\n`;
}
