import type { SceneJSON } from "./types";
import { parseSceneJSON } from "./schema";

/**
 * Round-trip helper: ensure an in-memory document still satisfies the schema
 * before upload / download. Does not read Babylon meshes (JSON is the source of truth).
 */
function ensureValid(data: SceneJSON): SceneJSON {
  return parseSceneJSON(data) as SceneJSON;
}

export function sceneToPrettyJSON(data: SceneJSON): string {
  return `${JSON.stringify(ensureValid(data), null, 2)}\n`;
}
