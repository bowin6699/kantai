/**
 * 译文质量只读校验（不写库、不触发翻译、不部署）。
 *
 * 检查项（与 `lib/translateGuard.ts` 的 CONSISTENCY_RULES 共用同一份规则表）：
 *  - 品牌错译：Opta 被中文化（欧宝体育 / 奥塔 / 奥普塔）
 *  - 绰号错译：Blaugrana 被译成「蓝衣军（团）」
 *  - 球队/人名：Sporting CP→葡萄牙体育、Villarreal→比利亚雷亚尔、
 *    Iraola→安东尼·伊拉奥拉、Yamal→拉明·亚马尔、Bellingham→贝林厄姆 等
 *  - 同篇译名不一致：安东尼/安托尼、沙巴/萨巴、拉明/拉米内 等混用
 *  - 足球时间短语：on the hour mark→第60分钟、stroke of half-time→半场结束前、
 *    dying minutes→最后阶段
 *
 * 用法：
 *   node scripts/check-translation-quality.mjs                  # 本地 articles 表最近 30 篇
 *   node scripts/check-translation-quality.mjs --limit=50
 *   node scripts/check-translation-quality.mjs --db=/path/to.db
 *   node scripts/check-translation-quality.mjs --input=sample.json
 *   node scripts/check-translation-quality.mjs --input=-         # 从 stdin 读 JSON
 *   node scripts/check-translation-quality.mjs --live            # 拉线上 worldnews 中英对照
 *   node scripts/check-translation-quality.mjs --live --limit=15
 *   node scripts/check-translation-quality.mjs --json            # 机器可读输出
 *   node scripts/check-translation-quality.mjs --verbose          # 同时列出 PASS 篇目
 *
 * --input 支持三种 JSON 形状（数组元素可以是字符串/对象）：
 *   ["中文标题", "中文正文…"]                                   // 只做纯中文扫描
 *   { "title": "中文标题", "paragraphs": ["中文正文…"],
 *     "title_en": "English title", "body_en": ["English…"] }     // 中英对照（可选）
 *   [ { "title": "...", "paragraphs": [...] }, ... ]
 *   （对象里用 title_zh/body_zh 也可以）
 *
 * 退出码：0 全部 PASS；1 有 FAIL 项；2 参数/环境错误。
 * 这是只读脚本：不写数据库、不发 POST、不需要 dev server 运行（--live 只 GET 只读接口）。
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(repoRoot);

const args = process.argv.slice(2);
const options = {
  limit: 30,
  db: process.env.ONEFOOTBALL_DB ?? path.join(repoRoot, ".data", "onefootball.db"),
  input: null,
  live: false,
  json: false,
  verbose: false,
  base: (process.env.FM_BASE ?? "https://kantai.bwin369.fun").replace(/\/+$/, ""),
};

for (const arg of args) {
  if (arg === "--live") options.live = true;
  else if (arg === "--json") options.json = true;
  else if (arg === "--verbose" || arg === "-v") options.verbose = true;
  else if (arg.startsWith("--limit=")) options.limit = Number(arg.slice("--limit=".length));
  else if (arg.startsWith("--db=")) options.db = arg.slice("--db=".length);
  else if (arg.startsWith("--input=")) options.input = arg.slice("--input=".length);
  else if (arg === "--help" || arg === "-h") {
    printHelp();
    process.exit(0);
  } else {
    console.error(`未知参数：${arg}（--help 查看用法）`);
    process.exit(2);
  }
}

if (!Number.isFinite(options.limit) || options.limit <= 0) {
  console.error(`--limit 必须是正整数，收到 ${options.limit}`);
  process.exit(2);
}

function printHelp() {
  console.log(`译文质量只读校验（不写库、不触发翻译）

  node scripts/check-translation-quality.mjs                  本地 articles 表最近 30 篇
  node scripts/check-translation-quality.mjs --limit=50       最近 50 篇
  node scripts/check-translation-quality.mjs --db=/path.db    指定数据库
  node scripts/check-translation-quality.mjs --input=sample.json
  node scripts/check-translation-quality.mjs --input=-        从 stdin 读 JSON
  node scripts/check-translation-quality.mjs --live           拉线上 worldnews 中英对照
  node scripts/check-translation-quality.mjs --json           机器可读输出
  node scripts/check-translation-quality.mjs --verbose        同时列出 PASS 篇目

环境变量
  ONEFOOTBALL_DB=/path/db   数据库路径（默认 .data/onefootball.db）
  FM_BASE=https://...       --live 使用的站点（默认 https://kantai.bwin369.fun）

退出码：0 全部 PASS；1 有 FAIL；2 参数/环境错误`);
}

/* ------------------------------------------------------------------ *
 * 加载规则（复用 lib/translateGuard.ts，避免脚本与线上规则两套口径）
 * ------------------------------------------------------------------ */

async function loadGuardRules() {
  let source = fs.readFileSync(path.join(repoRoot, "lib", "translateGuard.ts"), "utf8");
  // 质检只需要 CONSISTENCY_RULES 里的纯函数；把顶层 import 去掉，
  // 否则临时目录里会缺 `./zhNames` 等依赖（本脚本只跑规则，不跑翻译辅助函数）。
  source = source.replace(/^import[^;]*;[ \t]*$/gm, "");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "onefootball-quality-"));
  const target = path.join(tmpDir, "translateGuard.mts");
  fs.writeFileSync(target, source);
  const mod = await import(pathToFileURL(target).href);
  if (typeof mod.scanZhQuality !== "function" || typeof mod.checkTranslationConsistency !== "function") {
    throw new Error("lib/translateGuard.ts 没有导出 scanZhQuality / checkTranslationConsistency");
  }
  return mod;
}

/* ------------------------------------------------------------------ *
 * 数据源
 * ------------------------------------------------------------------ */

function parseParagraphs(value) {
  if (!value) return [];
  const text = String(value).trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.filter((p) => typeof p === "string");
    if (typeof parsed === "string") return [parsed];
  } catch {
    // 不是 JSON（历史数据/手工录入）：按空行分段。
  }
  return text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}

function loadFromDb(dbPath, limit) {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  if (!fs.existsSync(dbPath)) {
    throw new Error(`数据库不存在：${dbPath}`);
  }
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `select key, title_en, title_zh, body_en, body_zh, fetched_at
           from articles
          where body_zh is not null and trim(body_zh) <> ''
          order by fetched_at desc
          limit ?`,
      )
      .all(limit);
    return rows.map((row) => ({
      id: String(row.key),
      label: String(row.title_zh ?? "").slice(0, 40) || String(row.key).slice(0, 8),
      titleZh: String(row.title_zh ?? ""),
      paragraphsZh: parseParagraphs(row.body_zh),
      titleEn: String(row.title_en ?? ""),
      paragraphsEn: parseParagraphs(row.body_en),
      meta: row.fetched_at ? new Date(Number(row.fetched_at)).toISOString().slice(0, 10) : "",
    }));
  } finally {
    db.close();
  }
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

async function loadFromLive(base, limit) {
  const [en, zh] = await Promise.all([
    fetchJson(`${base}/api/fm/worldnews?lang=en&page=1`),
    fetchJson(`${base}/api/fm/worldnews?lang=zh&page=1`),
  ]);
  if (!Array.isArray(en) || !Array.isArray(zh)) {
    throw new Error("worldnews 接口返回的不是数组");
  }
  const zhById = new Map(zh.map((item) => [item?.id, item]));
  const out = [];
  for (const item of en) {
    if (!item || typeof item.id !== "string" || typeof item.title !== "string") continue;
    const zhItem = zhById.get(item.id);
    const titleZh = typeof zhItem?.title === "string" ? zhItem.title : "";
    out.push({
      id: item.id,
      label: titleZh.slice(0, 40) || item.id,
      titleZh,
      paragraphsZh: [],
      titleEn: item.title,
      paragraphsEn: [],
      meta: "live",
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** --input：数组元素可以是纯字符串（只做中文扫描）或对象（可带英文对照）。 */
function loadFromInput(inputPath) {
  const raw =
    inputPath === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(path.resolve(inputPath), "utf8");
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(`--input 不是合法 JSON：${err instanceof Error ? err.message : String(err)}`);
  }
  const items = Array.isArray(data) ? data : [data];
  const out = [];
  items.forEach((item, index) => {
    if (typeof item === "string") {
      out.push({
        id: `input-${index + 1}`,
        label: item.slice(0, 40),
        titleZh: item,
        paragraphsZh: [],
        titleEn: "",
        paragraphsEn: [],
        meta: "input",
      });
      return;
    }
    if (!item || typeof item !== "object") return;
    const titleZh = String(item.title_zh ?? item.title ?? "");
    const paragraphsZh = normalizeParagraphs(item.body_zh ?? item.paragraphs ?? []);
    out.push({
      id: `input-${index + 1}`,
      label: titleZh.slice(0, 40) || `input-${index + 1}`,
      titleZh,
      paragraphsZh,
      titleEn: String(item.title_en ?? item.en_title ?? ""),
      paragraphsEn: normalizeParagraphs(item.body_en ?? item.en_paragraphs ?? []),
      meta: "input",
    });
  });
  return out;
}

function normalizeParagraphs(value) {
  if (Array.isArray(value)) return value.filter((p) => typeof p === "string");
  if (typeof value === "string") return parseParagraphs(value);
  return [];
}

/* ------------------------------------------------------------------ *
 * 校验
 * ------------------------------------------------------------------ */

function mergeIssues(...groups) {
  const seen = new Set();
  const out = [];
  for (const group of groups) {
    for (const issue of group ?? []) {
      if (!issue || seen.has(issue.code)) continue;
      seen.add(issue.code);
      out.push(issue);
    }
  }
  return out;
}

function checkItem(item, checks) {
  const zhText = [item.titleZh, ...item.paragraphsZh].filter(Boolean).join("\n");
  const enText = [item.titleEn, ...item.paragraphsEn].filter(Boolean).join("\n");

  const issues = mergeIssues(
    checks.scanZhQuality(zhText),
    enText ? checks.checkTranslationConsistency(enText, zhText) : [],
  );

  return { item, issues, zhText };
}

/* ------------------------------------------------------------------ *
 * 输出
 * ------------------------------------------------------------------ */

const formatter = {
  printHeader(sourceLabel) {
    console.log("译文质量只读校验（不写库、不触发翻译）");
    console.log(`数据源：${sourceLabel}`);
    console.log("");
  },

  printItem(result) {
    const { item, issues, zhText } = result;
    if (issues.length === 0) {
      if (options.verbose) console.log(`PASS  ${item.id.slice(0, 12)}  ${item.label}`);
      return;
    }
    console.log(`FAIL  ${item.id.slice(0, 12)}  ${item.label}`);
    for (const issue of issues) {
      console.log(`      · [${issue.code}] ${issue.message}`);
    }
    if (options.verbose) {
      const snippet = zhText.replace(/\s+/g, " ").slice(0, 160);
      console.log(`      译文片段：${snippet}${zhText.length > 160 ? "…" : ""}`);
    }
    console.log("");
  },

  printSummary(results) {
    const failed = results.filter((r) => r.issues.length > 0);
    const codeCount = new Map();
    for (const result of failed) {
      for (const issue of result.issues) {
        codeCount.set(issue.code, (codeCount.get(issue.code) ?? 0) + 1);
      }
    }
    console.log("—".repeat(56));
    console.log(
      `总计 ${results.length} 篇：PASS ${results.length - failed.length}，FAIL ${failed.length}`,
    );
    if (codeCount.size > 0) {
      console.log("命中规则：");
      for (const [code, count] of [...codeCount.entries()].sort((a, b) => b[1] - a[1])) {
        console.log(`  ${code}  × ${count}`);
      }
    }
    console.log(failed.length === 0 ? "结论：全部通过" : "结论：存在失败项（退出码 1）");
  },
};

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */

async function main() {
  let checks;
  try {
    checks = await loadGuardRules();
  } catch (err) {
    console.error(`规则加载失败：${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }

  let items = [];
  let sourceLabel = "";
  try {
    if (options.input) {
      items = loadFromInput(options.input);
      sourceLabel = `--input ${options.input}`;
    } else if (options.live) {
      items = await loadFromLive(options.base, options.limit);
      sourceLabel = `${options.base}/api/fm/worldnews（中英对照，仅标题）`;
    } else {
      items = loadFromDb(options.db, options.limit);
      sourceLabel = `${options.db}（articles 表最近 ${options.limit} 篇）`;
    }
  } catch (err) {
    console.error(`数据加载失败：${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }

  if (items.length === 0) {
    console.error("没有可校验的条目（检查 --limit / --db / --input）。");
    process.exit(2);
  }

  const results = items.map((item) => checkItem(item, checks));

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          ok: results.every((result) => result.issues.length === 0),
          source: sourceLabel,
          total: results.length,
          failed: results
            .filter((result) => result.issues.length > 0)
            .map((result) => ({
              id: result.item.id,
              title: result.item.titleZh,
              issues: result.issues,
            })),
        },
        null,
        2,
      ),
    );
  } else {
    formatter.printHeader(sourceLabel);
    for (const result of results) formatter.printItem(result);
    formatter.printSummary(results);
  }

  process.exitCode = results.every((result) => result.issues.length === 0) ? 0 : 1;
}

await main();
