import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient, isScenesApiConfigured } from "./scenesApi";
import { MODEL_SCHEMA_VERSION } from "../models/types";

/**
 * Supabase models API (model editor library). Sibling of scenesApi, same
 * env + RLS conventions; the table lives in CLAUDE.md §9.1:
 *   models(id text pk, title text, category text, schema_version int, data jsonb, published bool, updated_at timestamptz)
 * When env or the table is missing, every call throws a readable error —
 * the model editor degrades to local export/import only.
 */

export type ModelRow = {
  id: string;
  title: string;
  category: string;
  schema_version: number;
  data: unknown;
  published: boolean;
};

export function isModelsApiConfigured(): boolean {
  return isScenesApiConfigured();
}

function client(): SupabaseClient {
  const c = getSupabaseClient();
  if (!c) throw new Error("Supabase 未配置（VITE_SUPABASE_*）");
  return c;
}

/** Fetch one published model recipe by id (null when it doesn't exist). */
export async function fetchModelRow(modelId: string): Promise<ModelRow | null> {
  const c = client();
  const { data, error } = await c
    .from("models")
    .select("id,title,category,schema_version,data,published")
    .eq("id", modelId)
    .maybeSingle();
  if (error) throw new Error(`云端读取失败: ${error.message}`);
  return (data as ModelRow | null) ?? null;
}

/** Upsert a model recipe under its own id, published for anonymous reads. */
export async function saveModelRow(json: {
  id: string;
  title: string;
  category: string;
  data: unknown;
}): Promise<void> {
  const c = client();
  const { error } = await c.from("models").upsert({
    id: json.id,
    title: json.title,
    category: json.category,
    schema_version: MODEL_SCHEMA_VERSION,
    data: json.data,
    published: true,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`云端保存失败: ${error.message}`);
}

/** List library models without pulling jsonb (title/category redundant columns). */
export async function listModelRows(): Promise<
  Array<{ id: string; title: string; category: string; updated_at: string }>
> {
  const c = client();
  const { data, error } = await c
    .from("models")
    .select("id,title,category,updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(`云端读取失败: ${error.message}`);
  return (data ?? []) as Array<{ id: string; title: string; category: string; updated_at: string }>;
}
