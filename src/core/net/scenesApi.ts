import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SCHEMA_VERSION } from "../scene/types";

/**
 * Supabase scenes API (P4). The table lives in CLAUDE.md §9.1:
 *   scenes(id text pk, title text, schema_version int, data jsonb, published bool, updated_at timestamptz)
 * When env is missing, every call throws a friendly error — callers must
 * fall back to the bundled fixture so the app still works offline.
 */

let client: SupabaseClient | null = null;

/**
 * Under plain Node (AI-pipeline CLI via tsx) `process` exists; in the browser
 * bundle it doesn't. Declared module-locally to avoid pulling in @types/node.
 */
declare const process: { env?: Record<string, string | undefined> } | undefined;

/**
 * Read VITE_* env in both runtimes: Vite injects `import.meta.env` in the
 * browser; the CLI runs the same module under plain Node (tsx), where only
 * process.env exists (loaded from .env by the script).
 */
function getEnv(key: string): string | undefined {
  const metaEnv = (import.meta as { env?: Record<string, string | undefined> })
    .env;
  const fromMeta = metaEnv?.[key];
  if (fromMeta !== undefined) return fromMeta;
  return typeof process === "undefined" ? undefined : process.env?.[key];
}

function getClient(): SupabaseClient | null {
  const url = getEnv("VITE_SUPABASE_URL");
  const key = getEnv("VITE_SUPABASE_ANON_KEY");
  if (!url || !key) return null;
  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** Shared anonymous client for sibling APIs (modelsApi) — null when unconfigured. */
export function getSupabaseClient(): SupabaseClient | null {
  return getClient();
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

/**
 * Lightweight index for the map list page (§15.5): the redundant title column
 * lets us list without pulling any jsonb. Only published rows are readable.
 */
export async function listSceneRows(): Promise<
  Array<{ id: string; title: string; updated_at: string }>
> {
  const c = getClient();
  if (!c) throw new Error("Supabase 未配置（VITE_SUPABASE_*）");
  const { data, error } = await c
    .from("scenes")
    .select("id,title,updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(`云端读取失败: ${error.message}`);
  return (data ?? []) as Array<{ id: string; title: string; updated_at: string }>;
}
