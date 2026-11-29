import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { Scene } from "@babylonjs/core/scene";
import type { FacadeStyle } from "../scene/types";

/** Materials are cached per Babylon Scene (WeakMap) so a torn-down scene
 *  takes its materials with it instead of leaking across scene swaps. */
const cacheByScene = new WeakMap<Scene, Map<string, StandardMaterial>>();

function mat(
  scene: Scene,
  key: string,
  color: Color3,
  opts?: { alpha?: number },
): StandardMaterial {
  let cache = cacheByScene.get(scene);
  if (!cache) {
    cache = new Map();
    cacheByScene.set(scene, cache);
  }
  const existing = cache.get(key);
  if (existing) {
    return existing;
  }
  const m = new StandardMaterial(key, scene);
  m.diffuseColor = color;
  m.specularColor = Color3.Black();
  if (opts?.alpha !== undefined) {
    m.alpha = opts.alpha;
    m.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  }
  cache.set(key, m);
  return m;
}

export function baseSoil(scene: Scene): StandardMaterial {
  return mat(scene, "mat_base_soil", new Color3(0.14, 0.16, 0.13));
}

export function roadAsphalt(scene: Scene): StandardMaterial {
  return mat(scene, "mat_road_asphalt", new Color3(0.18, 0.18, 0.2));
}

export function roadMarking(scene: Scene): StandardMaterial {
  return mat(scene, "mat_road_mark", new Color3(0.92, 0.92, 0.85));
}

export function sidewalk(scene: Scene): StandardMaterial {
  return mat(scene, "mat_sidewalk", new Color3(0.55, 0.55, 0.52));
}

export function grass(scene: Scene): StandardMaterial {
  return mat(scene, "mat_grass", new Color3(0.28, 0.45, 0.22));
}

export function plaza(scene: Scene): StandardMaterial {
  return mat(scene, "mat_plaza", new Color3(0.62, 0.6, 0.56));
}

export function facade(scene: Scene, style: FacadeStyle = "concrete"): StandardMaterial {
  switch (style) {
    case "brick":
      return mat(scene, "mat_facade_brick", new Color3(0.55, 0.28, 0.22));
    case "plaster":
      return mat(scene, "mat_facade_plaster", new Color3(0.82, 0.8, 0.74));
    case "concrete":
    default:
      return mat(scene, "mat_facade_concrete", new Color3(0.58, 0.6, 0.62));
  }
}

export function propMetal(scene: Scene): StandardMaterial {
  return mat(scene, "mat_prop_metal", new Color3(0.35, 0.38, 0.4));
}

export function propDark(scene: Scene): StandardMaterial {
  return mat(scene, "mat_prop_dark", new Color3(0.12, 0.12, 0.14));
}

export function logicSpawn(scene: Scene): StandardMaterial {
  return mat(scene, "mat_logic_spawn", new Color3(0.2, 0.75, 0.35), { alpha: 0.55 });
}

export function logicTrigger(scene: Scene): StandardMaterial {
  return mat(scene, "mat_logic_trigger", new Color3(0.9, 0.55, 0.15), { alpha: 0.35 });
}

/** Parse "#rrggbb" (validated at the schema layer) into a Babylon color. */
function colorFromHex(hex: string): Color3 {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return new Color3(r, g, b);
}

/** Flat stylized material for model-editor parts, cached per hex per scene. */
export function flatColorMat(scene: Scene, hex: string): StandardMaterial {
  return mat(scene, `mat_model_${hex.toLowerCase()}`, colorFromHex(hex));
}

/** Dispose all cached materials belonging to one scene. */
export function clearMaterialCache(scene: Scene): void {
  const cache = cacheByScene.get(scene);
  if (!cache) return;
  for (const m of cache.values()) {
    m.dispose();
  }
  cacheByScene.delete(scene);
}
