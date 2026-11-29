import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SCHEMA_VERSION } from "../scene/types";

/**
 * Supabase scenes API (P4). The table lives in CLAUDE.md §9.1:
 *   scenes(id text pk, title text, schema_version int, data jsonb, published bool, updated_at timestamptz)
 * When env is missing, every call throws a friendly error — callers must
 * fall back to the bundled fixture so the app still works offline.
 */

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return null;
  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

export function isScenesApiConfigured(): boolean {
  return getClient() !== null;
}

type SceneRow = {
  id: string;
  title: string;
  schema_version: number;
  data: unknown;
  published: boolean;
};

/** Fetch a published scene row by mapId. Throws with a readable message. */
export async function fetchSceneRow(mapId: string): Promise<SceneRow> {
  const c = getClient();
  if (!c) throw new Error("Supabase 未配置（VITE_SUPABASE_*）");
  const { data, error } = await c
    .from("scenes")
    .select("id,title,schema_version,data,published")
    .eq("id", mapId)
    .maybeSingle();
  if (error) throw new Error(`云端读取失败: ${error.message}`);
  if (!data) throw new Error(`地图不存在: ${mapId}`);
  return data as SceneRow;
}

/** Upsert the full SceneJSON under its own id, published for anonymous reads. */
export async function saveSceneRow(json: {
  id: string;
  title: string;
  data: unknown;
}): Promise<void> {
  const c = getClient();
  if (!c) throw new Error("Supabase 未配置（VITE_SUPABASE_*）");
  const { error } = await c.from("scenes").upsert({
    id: json.id,
    title: json.title,
    schema_version: SCHEMA_VERSION,
    data: json.data,
    published: true,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`云端保存失败: ${error.message}`);
}
