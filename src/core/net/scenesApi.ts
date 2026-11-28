/**
 * Supabase scenes API — stub for P4.
 * When env is missing, all methods no-op / return null so offline fixture path works.
 */

export type RemoteSceneRow = {
  id: string;
  title: string;
  schema_version: number;
  data: unknown;
  published: boolean;
};

function configured(): boolean {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  return Boolean(url && key && url.length > 0 && key.length > 0);
}

export function isScenesApiConfigured(): boolean {
  return configured();
}

/** P4: implement with @supabase/supabase-js. */
export async function fetchSceneById(
  _mapId: string,
): Promise<RemoteSceneRow | null> {
  if (!configured()) {
    return null;
  }
  // Intentionally not implemented until P4.
  console.warn("[scenesApi] fetchSceneById: not implemented yet (P4)");
  return null;
}
