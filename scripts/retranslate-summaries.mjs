#!/usr/bin/env node
/**
 * Round 41-D：旧「混引擎」摘要重译工具（`news_zh` 中 `id LIKE 'sum:%'` 的行）。
 *
 * 背景：Round 41-A 之后摘要缓存只认「当前引擎 + 当前 prompt 版本」
 * （`zhipu:glm-4-flash-250414#b1` / `Index-Translate-2B#p6`，见 lib/translate.ts）。
 * 历史库里还混着 zhipu `#a1/#a2` 与 B 站 `#p3/#p4/#p5` 的旧译文——这些译文来自
 * 「无术语表、每段独立请求」的旧链路，同一支球队在不同摘要里译名不一致。
 * 本工具把它们按新链路（整批翻译 + 命中术语表，不传球队 context）重译并覆盖。
 *
 * 用法：
 *   node --experimental-strip-types scripts/retranslate-summaries.mjs              # 只读统计（默认）
 *   node --experimental-strip-types scripts/retranslate-summaries.mjs --dry-run    # 同上
 *   node --experimental-strip-types scripts/retranslate-summaries.mjs --limit 20    # 只读统计 + 只看前 20 条候选
 *   node --experimental-strip-types scripts/retranslate-summaries.mjs --limit 5 --apply
 *   node --experimental-strip-types scripts/retranslate-summaries.mjs --apply       # 重译全部非当前版本
 *
 * 安全约束：
 *   - 默认 / `--dry-run` 用 **readOnly** 连接打开 SQLite：不写库、不联网；
 *   - 只有 `--apply` 才调用 `translateSummaries()`（会联网到翻译服务）并覆写 news_zh；
 *   - `--apply` 只允许写本仓库 `.data/` 下的数据库（`ONEFOOTBALL_DB` 也受此限制），
 *     拒绝把生产库 / 临时库当写入目标；除此之外没有任何副作用；
 *   - `TRANSLATE_STUB=1` 时拒绝 `--apply`（会把 `[zh] …` 占位译文写进真实缓存）。
 *
 * 写库说明：`translateSummaries()` 内部按**实际产出引擎**写 `news_zh.model`
 * （智谱失败整批降级 B 站时写 `Index-Translate-2B#p6`）。脚本不重复 upsert，
 * 避免把降级译文误标成智谱当前版本；结束后用只读连接回查确认真实写库条数。
 *
 * 环境变量：`ONEFOOTBALL_DB`（默认 `.data/onefootball.db`），`.env.local` / `.env`
 * 会自动加载（`ZHIPU_API_KEY`、`ZHIPU_MODEL`、`INDEX_TRANSLATE` 等）。
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

/* ------------------------------------------------------------------ *
 * 常量：与 lib/translate.ts 保持同步
 * ------------------------------------------------------------------ */

const ZHIPU_DEFAULT_MODEL = "glm-4-flash-250414";
/** lib/translate.ts:73 `const ZHIPU_PROMPT_VERSION = "b1"` */
const ZHIPU_PROMPT_VERSION = "b1";
/** lib/translate.ts:94 `const INDEX_MODEL = "Index-Translate-2B"` */
const INDEX_MODEL = "Index-Translate-2B";
/** lib/translate.ts:100 `const PROMPT_VERSION = "p6"` */
const INDEX_PROMPT_VERSION = "p6";
/** lib/translate.ts:91 `SUMMARY_BATCH_MAX_ITEMS = 6`：按批分块，单批失败不拖垮全量。 */
const SUMMARY_BATCH_MAX_ITEMS = 6;
const VERIFY_CHUNK = 100;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* ------------------------------------------------------------------ *
 * 参数
 * ------------------------------------------------------------------ */

const argv = process.argv.slice(2);
let apply = false;
let dryRunFlag = false;
let limit = 0;
let help = false;

function usage(exitCode = 0) {
  console.log(`旧「混引擎」摘要重译工具（Round 41-D）

用法：
  node --experimental-strip-types scripts/retranslate-summaries.mjs [--dry-run] [--limit N]
  node --experimental-strip-types scripts/retranslate-summaries.mjs --apply [--limit N]

选项：
  --dry-run    只读统计（默认行为，不写库、不联网）
  --apply      重译「非当前版本」的摘要并写回 news_zh（会联网）
  --limit N    本次最多处理/列出 N 条候选（默认 0 = 全部）
  -h, --help   显示本帮助

环境变量：
  ONEFOOTBALL_DB=/path   数据库路径（默认 .data/onefootball.db，--apply 只允许 .data/ 下）
  ZHIPU_API_KEY / ZHIPU_MODEL / INDEX_TRANSLATE / TRANSLATE_STUB 与站点一致
`);
  process.exit(exitCode);
}

for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === "--apply") {
    apply = true;
  } else if (arg === "--dry-run") {
    dryRunFlag = true;
  } else if (arg === "--help" || arg === "-h") {
    help = true;
  } else if (arg === "--limit" || arg.startsWith("--limit=")) {
    const raw = arg === "--limit" ? argv[(i += 1)] : arg.slice("--limit=".length);
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1) {
      console.error(`--limit 必须是正整数，收到：${raw ?? "(空)"}`);
      process.exit(2);
    }
    limit = parsed;
  } else {
    console.error(`未知参数：${arg}（--help 查看用法）`);
    process.exit(2);
  }
}

if (help) usage(0);
if (apply && dryRunFlag) {
  console.error("--apply 与 --dry-run 不能同时使用");
  process.exit(2);
}

/* ------------------------------------------------------------------ *
 * 环境 / 路径
 * ------------------------------------------------------------------ */

for (const name of [".env.local", ".env"]) {
  const file = path.join(repoRoot, name);
  if (!existsSync(file)) continue;
  try {
    process.loadEnvFile(file);
  } catch (err) {
    console.warn(`[warn] 读取 ${name} 失败（忽略）：${err instanceof Error ? err.message : err}`);
  }
}

const dbPath = path.resolve(process.cwd(), process.env.ONEFOOTBALL_DB?.trim() || ".data/onefootball.db");
const allowedDataDir = path.resolve(repoRoot, ".data");

function realOrResolve(target) {
  try {
    return realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function isUnder(child, dir) {
  const realChild = realOrResolve(child);
  const realDir = realOrResolve(dir);
  const rel = path.relative(realDir, realChild);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

if (apply && !isUnder(dbPath, allowedDataDir)) {
  console.error(`--apply 只允许写本地 ${allowedDataDir} 下的数据库，当前目标：${dbPath}`);
  console.error("（这是重译工具的硬保护：避免误连生产库 / 临时库。）");
  process.exit(2);
}
if (!existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}`);
  process.exit(2);
}

/* ------------------------------------------------------------------ *
 * 当前版本判定（与 lib/translate.ts resolveProvider 对齐）
 * ------------------------------------------------------------------ */

function activeSummaryModel() {
  if (process.env.TRANSLATE_STUB === "1") return "stub";
  if ((process.env.ZHIPU_API_KEY ?? "").trim()) {
    const model = (process.env.ZHIPU_MODEL ?? "").trim() || ZHIPU_DEFAULT_MODEL;
    return `zhipu:${model}#${ZHIPU_PROMPT_VERSION}`;
  }
  if (process.env.INDEX_TRANSLATE === "0") return null;
  return `${INDEX_MODEL}#${INDEX_PROMPT_VERSION}`;
}

/** 重译后可能出现在 news_zh.model 的值（智谱整批失败会降级 B 站）。 */
function acceptedModels(activeModel) {
  const models = new Set();
  if (!activeModel || activeModel === "stub") return models;
  models.add(activeModel);
  if (activeModel.startsWith("zhipu:") && process.env.INDEX_TRANSLATE !== "0") {
    models.add(`${INDEX_MODEL}#${INDEX_PROMPT_VERSION}`);
  }
  return models;
}

function openReadOnly() {
  try {
    return new DatabaseSync(dbPath, { readOnly: true });
  } catch (err) {
    console.error(`打开数据库失败：${dbPath}`);
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(2);
  }
}

function readSummaryRows() {
  const conn = openReadOnly();
  try {
    return conn
      .prepare(
        "SELECT id, title_en, title_zh, model, updated_at FROM news_zh " +
          "WHERE id LIKE 'sum:%' ORDER BY updated_at DESC, id",
      )
      .all();
  } finally {
    conn.close();
  }
}

function groupByModel(rows) {
  const counts = new Map();
  for (const row of rows) {
    const model = row.model ?? "(null)";
    counts.set(model, (counts.get(model) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function truncate(text, max) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function printStats(rows, activeModel) {
  const stale = activeModel ? rows.filter((row) => row.model !== activeModel) : rows.slice();

  console.log(`数据库          ${dbPath}`);
  console.log(`摘要行          ${rows.length} 条（news_zh, id LIKE 'sum:%'）`);
  if (rows.length === 0) {
    console.log("");
    return { stale, currentRows: 0 };
  }

  console.log("按 model 分组：");
  for (const [model, count] of groupByModel(rows)) {
    const tag = model === activeModel ? "  ← 当前版本" : "";
    console.log(`  ${String(count).padStart(6)}  ${model}${tag}`);
  }

  console.log("");
  if (activeModel) {
    console.log(`当前版本        ${activeModel}`);
    console.log(
      `非当前版本      ${stale.length} 条${stale.length === 0 ? "（无需重译）" : ""}`,
    );
  } else {
    console.log("当前版本        （无可用翻译通道：未配置 ZHIPU_API_KEY 且 INDEX_TRANSLATE=0）");
    console.log(`非当前版本      ${stale.length} 条（无法判定当前版本，按全部处理）`);
  }
  return { stale, currentRows: rows.length - stale.length };
}

function printCandidates(candidates, totalStale) {
  console.log(
    `本次候选        ${candidates.length} 条${limit > 0 ? `（--limit ${limit}，共 ${totalStale} 条非当前版本）` : "（全部）"}`,
  );
  if (candidates.length === 0) return;
  const samples = candidates.slice(0, 3);
  for (const row of samples) {
    console.log(
      `  ${row.id.slice(0, 12)}…  ${row.model ?? "(null)"}  ${truncate(row.title_en, 70)}`,
    );
  }
  if (candidates.length > samples.length) {
    console.log(`  …其余 ${candidates.length - samples.length} 条省略`);
  }
}

/* ------------------------------------------------------------------ *
 * --apply：加载真实 lib/translate.ts（registerHooks 补 .ts 后缀 / 模块打桩）
 * ------------------------------------------------------------------ */

function withTsExtension(specifier) {
  if (!specifier.startsWith(".")) return null;
  if (/\.[cm]?[jt]sx?$/.test(specifier)) return null;
  return `${specifier}.ts`;
}

/** translate.ts / translateConfig.ts 里的 `import "server-only"`、Next 运行时打桩；db 用真库。 */
function installModuleHooks() {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "server-only") return { url: "stub:server-only", shortCircuit: true };
      if (specifier === "next/server") return { url: "stub:next-server", shortCircuit: true };
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        const withTs = withTsExtension(specifier);
        if (!withTs) throw error;
        return nextResolve(withTs, context);
      }
    },
    load(url, context, nextLoad) {
      if (url === "stub:server-only") {
        return { format: "module", source: "", shortCircuit: true };
      }
      if (url === "stub:next-server") {
        return {
          format: "module",
          source: 'export function after(task) { globalThis.__AFTER_QUEUE?.push?.(task); }',
          shortCircuit: true,
        };
      }
      // 源码里 `import generated from "./zhNames.generated.json"` 没有 import attribute。
      if (url.endsWith(".json")) {
        return {
          format: "json",
          source: readFileSync(fileURLToPath(url), "utf8"),
          shortCircuit: true,
        };
      }
      return nextLoad(url, context);
    },
  });
}

async function loadTranslator() {
  if (typeof registerHooks !== "function") {
    throw new Error("当前 Node 没有 module.registerHooks（需要 Node >= 22.15）");
  }
  if (process.features.typescript === "none") {
    throw new Error(
      "当前 Node 不能擦除 TypeScript 类型，请用 Node >= 22.18 或在命令中加 --experimental-strip-types",
    );
  }

  installModuleHooks();
  // 让 lib/db.ts 打开与本脚本完全相同的库；schema 用仓库内的 db/schema.sql。
  process.env.ONEFOOTBALL_DB = dbPath;
  process.env.ONEFOOTBALL_SCHEMA ??= path.join(repoRoot, "db", "schema.sql");

  return import("../lib/translate.ts");
}

/** 只读回查：候选行里有多少条 model 已经变成「当前版本（或降级 B 站版本）」。 */
function countRewritten(candidates, allowed) {
  if (candidates.length === 0) return 0;
  const previous = new Map(candidates.map((row) => [row.id, row.model]));
  const conn = openReadOnly();
  try {
    let written = 0;
    const ids = [...previous.keys()];
    for (let i = 0; i < ids.length; i += VERIFY_CHUNK) {
      const chunk = ids.slice(i, i + VERIFY_CHUNK);
      const placeholders = chunk.map(() => "?").join(", ");
      const rows = conn
        .prepare(`SELECT id, model FROM news_zh WHERE id IN (${placeholders})`)
        .all(...chunk);
      for (const row of rows) {
        if (row.model !== previous.get(row.id) && allowed.has(row.model)) written += 1;
      }
    }
    return written;
  } finally {
    conn.close();
  }
}

async function runApply(rows, activeModel, stale) {
  if (!activeModel) {
    console.error("没有可用的翻译通道：未配置 ZHIPU_API_KEY 且 INDEX_TRANSLATE=0，--apply 无法执行");
    process.exit(2);
  }
  if (activeModel === "stub") {
    console.error(
      "TRANSLATE_STUB=1 时 translateSummaries 会返回 `[zh] …` 占位译文；--apply 拒绝把占位内容写进真实缓存。",
    );
    process.exit(2);
  }

  const target = limit > 0 ? stale.slice(0, limit) : stale;
  const skippedAlreadyCurrent = rows.length - stale.length;
  const skippedBeyondLimit = stale.length - target.length;

  console.log("");
  if (target.length === 0) {
    console.log(`重译 0 / 跳过 ${rows.length} / 失败 0`);
    console.log(`（${rows.length} 条摘要都已是当前版本 ${activeModel}，无需处理）`);
    return;
  }
  console.log(`开始重译：${target.length} 条（整批 + 术语表，不传球队 context）…`);

  const { translateSummaries } = await loadTranslator();
  const results = new Map();
  const startedAt = Date.now();

  for (let i = 0; i < target.length; i += SUMMARY_BATCH_MAX_ITEMS) {
    const chunk = target.slice(i, i + SUMMARY_BATCH_MAX_ITEMS);
    const items = chunk
      .filter((row) => typeof row.title_en === "string" && row.title_en.trim())
      .map((row) => ({ id: row.id, text: row.title_en }));
    if (items.length > 0) {
      const translated = await translateSummaries(items);
      for (const [id, zh] of translated) results.set(id, zh);
    }
    const processed = Math.min(i + SUMMARY_BATCH_MAX_ITEMS, target.length);
    if (i === 0 || i % (SUMMARY_BATCH_MAX_ITEMS * 10) === 0 || processed === target.length) {
      const elapsed = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
      console.log(
        `  进度 ${processed}/${target.length}（翻译返回 ${results.size} 条，耗时 ${elapsed}s）`,
      );
    }
  }

  // 真实写库由 translateSummaries 内部完成（按实际引擎写 model），这里只读回查。
  const allowed = acceptedModels(activeModel);
  const written = countRewritten(target, allowed);
  const skipped = skippedAlreadyCurrent + skippedBeyondLimit;
  const failed = target.length - written;

  console.log("");
  console.log(`重译 ${written} / 跳过 ${skipped} / 失败 ${failed}`);
  console.log(
    `  跳过明细：已是当前版本 ${skippedAlreadyCurrent} 条` +
      (skippedBeyondLimit > 0 ? `、超出 --limit 未处理 ${skippedBeyondLimit} 条` : ""),
  );
  if (failed > 0) {
    console.warn(
      `  ${failed} 条未写入（上游超时/限流/质检未过），旧译文保持不变；可稍后重跑 --apply。`,
    );
  }
  if (results.size !== written) {
    console.warn(
      `  注意：翻译返回 ${results.size} 条，但回查只确认 ${written} 条写库——可能有批次写库失败。`,
    );
  }

  const after = readSummaryRows();
  printStats(after, activeModel);
  if (failed > 0) process.exitCode = 1;
}

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */

const activeModel = activeSummaryModel();
const rows = readSummaryRows();
const { stale } = printStats(rows, activeModel);
const candidates = limit > 0 ? stale.slice(0, limit) : stale;

if (!apply) {
  console.log("");
  console.log("[dry-run] 只读统计：不调用翻译、不写库。");
  printCandidates(candidates, stale.length);
  console.log("");
  console.log("加 --apply 才会重译并写回 news_zh（建议先加 --limit 5 试跑）。");
} else {
  await runApply(rows, activeModel, stale);
}
