/**
 * Zod contract for ModelDef (parametric model recipes). Single source of
 * truth for validating anything a user/AI authors in the model editor or
 * embeds into a SceneJSON (`models` field). Strict: unknown keys fail.
 */
import { z } from "zod";
import { MODEL_SCHEMA_VERSION } from "./types";
import type { ModelDef } from "./types";

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "颜色必须是 #rrggbb");

/** Numeric field: constant or `{ param, mult?, add? }` binding. */
const numOrBinding = z.union([
  z.number(),
  z
    .object({
      param: z.string().min(1).max(64),
      mult: z.number().optional(),
      add: z.number().optional(),
    })
    .strict(),
]);

const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const partBase = {
  id: z.string().min(1).max(64),
  /** Position components may bind to params (e.g. a roof following floors). */
  pos: z.tuple([numOrBinding, numOrBinding, numOrBinding]),
  rot: vec3.optional(),
  color: hexColor,
  visibleIf: z
    .object({
      param: z.string().min(1).max(64),
      equals: z.union([z.number(), z.boolean(), z.string().max(64)]),
    })
    .strict()
    .optional(),
};

const modelPartSchema = z.discriminatedUnion("kind", [
  z.object({ ...partBase, kind: z.literal("box"), size: z.tuple([numOrBinding, numOrBinding, numOrBinding]) }).strict(),
  z
    .object({
      ...partBase,
      kind: z.literal("cylinder"),
      diameter: numOrBinding,
      diameterTop: numOrBinding.optional(),
      height: numOrBinding,
      tess: z.number().int().min(3).max(64).optional(),
    })
    .strict(),
  z
    .object({ ...partBase, kind: z.literal("cone"), diameter: numOrBinding, height: numOrBinding, tess: z.number().int().min(3).max(64).optional() })
    .strict(),
  z.object({ ...partBase, kind: z.literal("sphere"), diameter: numOrBinding }).strict(),
  z
    .object({
      ...partBase,
      kind: z.literal("extrude"),
      profile: z.array(z.tuple([z.number(), z.number()])).min(3).max(32),
      depth: numOrBinding,
    })
    .strict(),
]);

const modelParamDefSchema = z.discriminatedUnion("type", [
  z
    .object({
      key: z.string().min(1).max(64),
      label: z.string().min(1).max(40),
      type: z.literal("number"),
      min: z.number(),
      max: z.number(),
      step: z.number().positive(),
      default: z.number(),
    })
    .strict(),
  z
    .object({
      key: z.string().min(1).max(64),
      label: z.string().min(1).max(40),
      type: z.literal("enum"),
      options: z.array(z.string().max(64)).min(1).max(16),
      default: z.string().max(64),
    })
    .strict(),
  z
    .object({ key: z.string().min(1).max(64), label: z.string().min(1).max(40), type: z.literal("boolean"), default: z.boolean() })
    .strict(),
]);

export const modelDefSchema = z
  .object({
    schema: z.literal(MODEL_SCHEMA_VERSION),
    id: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, "id 仅小写字母/数字/下划线,字母开头"),
    title: z.string().min(1).max(120),
    layer: z.enum(["base", "overlay"]),
    category: z.enum(["building", "prop", "nature", "custom"]),
    params: z.array(modelParamDefSchema).max(16).optional(),
    parts: z.array(modelPartSchema).max(128),
  })
  .strict()
  .superRefine((def, ctx) => {
    const seen = new Set<string>();
    for (const [i, part] of def.parts.entries()) {
      if (seen.has(part.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["parts", i, "id"], message: `部件 id 重复: ${part.id}` });
      }
      seen.add(part.id);
    }
  });

export type ModelDefParsed = z.infer<typeof modelDefSchema>;

export function safeParseModelDef(input: unknown) {
  return modelDefSchema.safeParse(input);
}

export function parseModelDef(input: unknown): ModelDef {
  // Zod's inferred shape (mutable arrays, optional-with-undefined) maps onto
  // the hand-written ModelDef — same dual-source cast convention as
  // parseSceneJSON(data) as SceneJSON.
  return modelDefSchema.parse(input) as unknown as ModelDef;
}
