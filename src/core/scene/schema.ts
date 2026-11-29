import { z } from "zod";
import { GRID_SIZE, SCHEMA_VERSION } from "./types";
import { modelDefSchema } from "../models/schema";

const rotYSchema = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);

const catalogTypeSchema = z.enum([
  "road_straight",
  "road_corner",
  "road_t",
  "road_cross",
  "road_end",
  "ground_grass",
  "ground_plaza",
  "bldg_1f",
  "bldg_2f",
  "bldg_3f",
  "prop_streetlight",
  "prop_bin",
  "prop_bench",
  "spawn_player",
  "trigger_box",
  "model_ref",
]);

/** Strict params for the 15 static parts: only known keys; unknown keys fail. */
const staticEntityParamsSchema = z
  .object({
    marking: z.enum(["none", "dashed", "solid"]).optional(),
    facade: z.enum(["concrete", "brick", "plaster"]).optional(),
    lit: z.boolean().optional(),
    action: z.string().min(1).max(128).optional(),
  })
  .strict();

/**
 * model_ref params: `model` (embedded ModelDef id) plus that model's
 * declared parameter values. Declared keys can't be checked here (they
 * live in the referenced ModelDef), so the shape allows primitive-typed
 * extras and validate.ts rejects keys the model never declared.
 */
const modelRefParamsSchema = z
  .object({
    model: z.string().min(1).max(64),
  })
  .catchall(z.union([z.number(), z.boolean(), z.string().max(64)]));

const entityParamsSchema = z.union([staticEntityParamsSchema, modelRefParamsSchema]);

const entityInstanceSchema = z
  .object({
    id: z.string().min(1).max(64),
    type: catalogTypeSchema,
    gx: z.number().int(),
    gz: z.number().int(),
    rotY: rotYSchema,
    params: entityParamsSchema.optional(),
  })
  .strict();

export const sceneJSONSchema = z
  .object({
    schema: z.literal(SCHEMA_VERSION),
    id: z.string().min(1).max(64),
    title: z.string().min(1).max(120),
    grid: z.literal(GRID_SIZE),
    entities: z.array(entityInstanceSchema).max(50_000),
    models: z.array(modelDefSchema).max(200).optional(),
    spawns: z
      .object({
        player: z
          .object({
            gx: z.number().int(),
            gz: z.number().int(),
            rotY: rotYSchema.optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.entities.forEach((e, i) => {
      if (seen.has(e.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["entities", i, "id"],
          message: `Duplicate entity id: ${e.id}`,
        });
      }
      seen.add(e.id);
    });
  });

export type SceneJSONParsed = z.infer<typeof sceneJSONSchema>;

export function parseSceneJSON(input: unknown): SceneJSONParsed {
  return sceneJSONSchema.parse(input);
}

export function safeParseSceneJSON(input: unknown) {
  return sceneJSONSchema.safeParse(input);
}
