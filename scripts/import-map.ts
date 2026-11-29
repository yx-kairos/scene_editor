/**
 * AI map pipeline CLI (CLAUDE.md §15.1): validate a generated map JSON,
 * then upload it to Supabase and print the mapId. LLM calls happen OUTSIDE
 * this repo — the loop is: external LLM → this CLI → fix by issue codes → retry.
 *
 * Usage:
 *   npm run import:map -- <map.json>            validate + upload, print mapId
 *   npm run import:map -- <map.json> --offline  validate only, no upload
 *   npm run import:map -- --print-prompt        print the LLM catalog prompt
 *
 * Exit codes: 0 ok · 1 map rejected (unparseable or invalid) · 2 usage/IO/cloud error.
 * The last stdout line is always machine-readable JSON for the retry loop.
 *
 * Env: needs VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY for upload; they are
 * read from .env at the repo root (import.meta.env doesn't exist under tsx).
 * Not covered by tsconfig's include (like test-schema) — actually run it.
 */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { validateMap } from "../src/core/scene/validate";
import { safeParseSceneJSON } from "../src/core/scene/schema";
import {
  isScenesApiConfigured,
  saveSceneRow,
} from "../src/core/net/scenesApi";
import { buildCatalogPrompt } from "./aiPrompt";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Minimal .env loader (KEY=VALUE lines; existing process.env wins). */
function loadDotEnv(): void {
  let raw: string;
  try {
    raw = readFileSync(resolve(__dirname, "../.env"), "utf8");
  } catch {
    return; // no .env → offline mode; upload will report a friendly error
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    const key = m[1] as string;
    let value = (m[2] ?? "").trim();
    const quote = value[0];
    if (
      value.length >= 2 &&
      (quote === '"' || quote === "'") &&
      value.endsWith(quote)
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** Tolerate LLM output wrapped in markdown fences; strip BOM (Windows editors). */
function stripWrapping(text: string): { text: string; stripped: boolean } {
  let t = text.replace(/^\uFEFF/, "").trim();
  const fenced = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n?\s*```$/.exec(t);
  if (fenced) {
    return { text: (fenced[1] ?? "").trim(), stripped: true };
  }
  return { text: t, stripped: false };
}

function main(): void {
  const args = process.argv.slice(2);
  const printPrompt = args.includes("--print-prompt");
  const offline = args.includes("--offline");
  const positional = args.filter((a) => !a.startsWith("--"));

  if (printPrompt) {
    console.log(buildCatalogPrompt());
    return;
  }

  if (positional.length !== 1) {
    console.error(
      [
        "用法:",
        "  npm run import:map -- <map.json>            校验 + 入库,打印 mapId",
        "  npm run import:map -- <map.json> --offline  只校验不入库",
        "  npm run import:map -- --print-prompt        打印给 LLM 的零件目录 prompt",
      ].join("\n"),
    );
    process.exit(2);
  }

  const filePath = resolve(process.cwd(), positional[0] as string);

  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (err) {
    console.error(`读不到文件: ${filePath}\n${String(err)}`);
    process.exit(2);
  }

  const { text: jsonText, stripped } = stripWrapping(text);
  if (stripped) {
    console.log("(已自动剥掉 markdown 代码栅栏;下次让模型直接输出纯 JSON)");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(jsonText) as unknown;
  } catch (err) {
    console.error(`JSON 解析失败 (${filePath}):\n${String(err)}`);
    console.log(
      JSON.stringify({
        ok: false,
        stage: "parse",
        error: String(err),
      }),
    );
    process.exit(1);
  }

  const result = validateMap(raw);
  if (!result.ok) {
    console.error(`\n❌ 校验未通过,共 ${result.issues.length} 处:`);
    for (const issue of result.issues) {
      console.error(
        `  - [${issue.code}] ${issue.message}${issue.entityId ? ` (entity: ${issue.entityId})` : ""}`,
      );
    }
    console.error(
      "\n按 code 修复后重试:schema=结构/字段非法 · cell-overlap=同格多个 base · " +
        "road-void-interface=接口指向空格 · road-mismatch=相邻接口没对上",
    );
    console.log(JSON.stringify({ ok: false, stage: "validate", issues: result.issues }));
    process.exit(1);
  }

  const parsed = safeParseSceneJSON(raw);
  if (!parsed.success) {
    // Defensive: validateMap already gates on schema; unreachable in practice.
    console.error("内部错误: 校验通过但 schema 解析失败");
    process.exit(2);
  }
  const scene = parsed.data;

  if (offline) {
    console.log(`\n✅ 校验通过(离线模式,未入库): ${scene.title} (${scene.entities.length} 实体)`);
    console.log(JSON.stringify({ ok: true, offline: true, mapId: scene.id }));
    return;
  }

  loadDotEnv();
  if (!isScenesApiConfigured()) {
    console.error(
      "云端未配置:仓库根目录 .env 需含 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY" +
        "(参考 .env.example)。只想本地校验可加 --offline。",
    );
    console.log(JSON.stringify({ ok: false, stage: "cloud", error: "supabase env missing" }));
    process.exit(2);
  }

  saveSceneRow({ id: scene.id, title: scene.title, data: scene })
    .then(() => {
      console.log(`\n✅ 校验通过,已入库:`);
      console.log(`  mapId: ${scene.id}`);
      console.log(`  标题:  ${scene.title} (${scene.entities.length} 实体)`);
      console.log(`  试玩:  http://localhost:5173/?mode=play&mapId=${scene.id}`);
      console.log(`  编辑:  http://localhost:5173/?mapId=${scene.id}`);
      console.log(JSON.stringify({ ok: true, mapId: scene.id }));
    })
    .catch((err: unknown) => {
      console.error(`云端保存失败: ${String(err)}`);
      console.log(JSON.stringify({ ok: false, stage: "cloud", error: String(err) }));
      process.exit(2);
    });
}

main();
