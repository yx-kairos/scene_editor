import { z } from "zod";
import { GRID_SIZE, SCHEMA_VERSION } from "./types";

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
]);

/** Strict params: only known keys; unknown keys fail. */
const entityParamsSchema = z
  .object({
    marking: z.enum(["none", "dashed", "solid"]).optional(),
    facade: z.enum(["concrete", "brick", "plaster"]).optional(),
    lit: z.boolean().optional(),
    action: z.string().min(1).max(128).optional(),
  })
  .strict();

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
