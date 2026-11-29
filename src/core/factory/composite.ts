/**
 * Factory for `model_ref` entities: evaluate the referenced ModelDef and
 * build one child mesh per part under a TransformNode root — same
 * parenting/metadata pattern as props.ts (Document tracks by metadata and
 * disposes children + empty parents).
 *
 * Model space is meters, origin at footprint center on the ground. All
 * primitives are CENTER-anchored at part.pos; extrude solids span
 * y ∈ [pos.y − depth/2, pos.y + depth/2] so profiles feel like slabs.
 */
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { FactoryContext } from "../catalog/registry";
import { evaluateModelDef } from "../models/evaluate";
import type { EvaluatedPart } from "../models/evaluate";
import { gridToWorld } from "../scene/types";
import type { EntityInstance } from "../scene/types";
import { flatColorMat } from "./materials";

const DEG = Math.PI / 180;

function buildPartMesh(
  scene: FactoryContext["scene"],
  entity: EntityInstance,
  index: number,
  part: EvaluatedPart,
): AbstractMesh {
  const name = `${entity.id}_p${index}_${part.id}`;
  const rot = part.rot;
  switch (part.kind) {
    case "box": {
      const [w, h, d] = part.size as [number, number, number];
      const mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
      mesh.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
      return mesh;
    }
    case "cylinder": {
      const mesh = MeshBuilder.CreateCylinder(
        name,
        {
          diameter: part.diameter,
          diameterTop: part.diameterTop,
          height: part.height,
          tessellation: part.tess,
        },
        scene,
      );
      mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
      mesh.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
      return mesh;
    }
    case "cone": {
      const mesh = MeshBuilder.CreateCylinder(
        name,
        { diameter: part.diameter, diameterTop: 0, height: part.height, tessellation: part.tess },
        scene,
      );
      mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
      mesh.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
      return mesh;
    }
    case "sphere": {
      const mesh = MeshBuilder.CreateSphere(name, { diameter: part.diameter, segments: 10 }, scene);
      mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
      mesh.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
      return mesh;
    }
    case "extrude": {
      // Profile lives in the local XZ plane; Babylon extrudes an XY shape
      // along +Z. Map (px, pz) → shape (px, −pz), extrude by depth, then
      // Rx(−90°) so shape-Y becomes world −Z and the extrusion axis +Y:
      // (x, y, z) → (x, z, −y) ⇒ world z = −(−pz) = pz. Center-anchor the
      // solid on part.pos by shifting half the depth down.
      const shape = part.profile.map(([px, pz]) => new Vector3(px, -pz, 0));
      const depth = part.depth;
      const mesh = MeshBuilder.ExtrudeShape(
        name,
        {
          shape,
          path: [new Vector3(0, 0, 0), new Vector3(0, 0, depth)],
          cap: Mesh.CAP_ALL,
        },
        scene,
      );
      mesh.rotation.set(-Math.PI / 2 + rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
      mesh.position.set(part.pos[0], part.pos[1] - depth / 2, part.pos[2]);
      return mesh;
    }
  }
}

export function createModelComposite(
  ctx: FactoryContext,
  instance: EntityInstance,
): AbstractMesh {
  const scene = ctx.scene;
  const modelId = instance.params?.model;
  if (!modelId) {
    throw new Error(`model_ref 实体缺少 params.model: ${instance.id}`);
  }
  const def = ctx.models?.get(modelId);
  if (!def) {
    throw new Error(`模型未内嵌: ${modelId} (entity ${instance.id}) — 地图 JSON 需包含 models 配方`);
  }
  const parts = evaluateModelDef(def, instance.params);

  const root = new TransformNode(`model_ref_${instance.id}`, scene);
  root.metadata = { entityId: instance.id, type: instance.type };
  const { x, y, z } = gridToWorld(instance.gx, instance.gz);
  root.position.set(x, y, z);
  root.rotation.y = (instance.rotY * Math.PI) / 180;

  let primary: AbstractMesh | undefined;
  parts.forEach((part, index) => {
    const mesh = buildPartMesh(scene, instance, index, part);
    mesh.material = flatColorMat(scene, part.color);
    mesh.isPickable = true;
    mesh.parent = root;
    mesh.metadata = root.metadata;
    primary ??= mesh;
  });

  if (!primary) {
    // All parts filtered out by visibleIf — keep a pickable anchor so the
    // entity stays selectable/deletable in the editor.
    primary = MeshBuilder.CreateBox(`model_ref_${instance.id}_anchor`, { size: 0.4 }, scene);
    primary.isVisible = false;
    primary.position.set(0, 0.2, 0);
    primary.parent = root;
    primary.metadata = root.metadata;
    primary.isPickable = true;
  }
  primary.name = `model_ref_${instance.id}`;
  return primary;
}
