/**
 * Pre-warm / inspect the Chinese headline cache (`news_zh`).
 *
 *   env -u NODE_OPTIONS node scripts/translate-news.mjs --pages=3
 *   env -u NODE_OPTIONS TRANSLATE_STUB=1 INDEX_TRANSLATE=0 node scripts/translate-news.mjs --pages=1
 *   env -u NODE_OPTIONS node scripts/translate-news.mjs --stats
 *
 * How it works
 *  - Fetches English headlines through the running dev proxy
 *    (`/api/fm/worldnews?lang=en&page=N`, override with FM_BASE) so the script
 *    exercises exactly the payload the route will see.
 *  - Imports `lib/translate.ts` directly (TypeScript type stripping), mirroring
 *    `scripts/db-stats.mjs`: `lib/db.ts` and `lib/translate.ts` are copied to a
 *    temp dir as `.mts`. The `server-only` marker is stripped and the relative
 *    `./db` import is pointed at the copied module, because plain Node has no
 *    Next.js bundler aliases.
 *  - Writes to the same SQLite file the dev server uses (`.data/onefootball.db`
 *    by default), which is what makes a stub warm-up visible through curl.
 *
 * This is also the "no dev restart" test path: the dev server keeps running
 * without TRANSLATE_STUB, the script writes `[zh] …` rows, and the next
 * `lang=zh` request serves them from cache.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(repoRoot);
process.env.ONEFOOTBALL_DB ??= path.join(repoRoot, ".data", "onefootball.db");

const args = process.argv.slice(2);
let pages = 1;
let statsOnly = false;

for (const arg of args) {
  if (arg === "--stats") {
    statsOnly = true;
  } else if (arg === "--help" || arg === "-h") {
    console.log(`
预热 / 查看新闻中文标题缓存

  node scripts/translate-news.mjs [--pages=N]   预热 worldnews 前 N 页（默认 1）
  node scripts/translate-news.mjs --stats       只打印 news_zh 统计，不联网

环境变量
  INDEX_TRANSLATE=0       关闭在线翻译（配合 stub 可完全离线）
  TRANSLATE_STUB=1        使用 [zh] 前缀的假翻译（本地验证用，不联网）
  INDEX_TRANSLATE_URL=... 覆盖翻译端点（默认 B 站 Index-Translate）
  FM_BASE=http://...      代理地址（默认 http://localhost:3000）
  ONEFOOTBALL_DB=/path    数据库路径（默认 .data/onefootball.db）
`);
    process.exit(0);
  } else if (arg.startsWith("--pages=")) {
    pages = Number(arg.slice("--pages=".length));
  } else {
    console.error(`未知参数：${arg}（--help 查看用法）`);
    process.exit(2);
  }
}

if (!statsOnly && (!Number.isInteger(pages) || pages < 1 || pages > 50)) {
  console.error(`--pages 必须是 1..50 的整数，收到 ${pages}`);
  process.exit(2);
}

const base = (process.env.FM_BASE ?? "http://localhost:3000").replace(/\/+$/, "");

function activeProvider() {
  if (process.env.TRANSLATE_STUB === "1") return "stub（[zh] 前缀，不联网）";
  if (process.env.INDEX_TRANSLATE === "0") return "（已关闭，标题将保持英文）";
  return "index-translate / Index-Translate-2B（免 Key）";
}

function fail(message) {
  throw new Error(message);
}

function updatedAtMap(conn, ids) {
  const map = new Map();
  if (ids.length === 0) return map;
  const placeholders = ids.map(() => "?").join(", ");
  const rows = conn
    .prepare(`SELECT id, updated_at FROM news_zh WHERE id IN (${placeholders})`)
    .all(...ids);
  for (const row of rows) map.set(row.id, row.updated_at);
  return map;
}

function printNewsStats(conn) {
  const total = conn.prepare("SELECT COUNT(*) AS n FROM news_zh").get().n;
  const models = conn
    .prepare(
      `SELECT COALESCE(model, '(null)') AS model, COUNT(*) AS n
         FROM news_zh GROUP BY model ORDER BY n DESC, model`,
    )
    .all();
  const latest = conn.prepare("SELECT MAX(updated_at) AS t FROM news_zh").get().t;

  console.log(`db            ${process.env.ONEFOOTBALL_DB}`);
  console.log(`news_zh rows  ${total}`);
  if (models.length > 0) {
    console.log(
      `model         ${models.map((row) => `${row.model}=${row.n}`).join("  ")}`,
    );
  }
  console.log(
    `latest update ${latest ? new Date(latest).toISOString() : "—"}`,
  );
}

async function fetchPage(page) {
  const url = `${base}/api/fm/worldnews?lang=en&page=${page}`;
  let res;
  try {
    res = await fetch(url);
  } catch (err) {
    fail(
      `无法连接 ${url}：${err instanceof Error ? err.message : String(err)}（先确认 dev server 在 ${base}）`,
    );
  }
  if (!res.ok) fail(`${url} 返回 HTTP ${res.status}`);
  const data = await res.json().catch(() => null);
  if (!Array.isArray(data)) fail(`${url} 返回的不是数组，无法预热`);
  return data;
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "onefootball-translate-"));

  try {
    const dbSource = fs.readFileSync(path.join(repoRoot, "lib", "db.ts"), "utf8");
    fs.writeFileSync(path.join(tmpDir, "db.mts"), dbSource);

    const translateSource = fs
      .readFileSync(path.join(repoRoot, "lib", "translate.ts"), "utf8")
      .replace(/^import\s+["']server-only["'];?\s*$/m, "")
      .replace(/(from\s+["'])\.\/db(["'])/g, "$1./db.mts$2");
    fs.writeFileSync(path.join(tmpDir, "translate.mts"), translateSource);

    const db = await import(pathToFileURL(path.join(tmpDir, "db.mts")).href);
    const translate = await import(
      pathToFileURL(path.join(tmpDir, "translate.mts")).href
    );

    db.initDb();
    const conn = db.getDb();

    console.log(`base          ${base}`);
    console.log(`provider      ${activeProvider()}`);
    printNewsStats(conn);

    if (statsOnly) return;

    const items = [];
    const seen = new Set();
    for (let page = 1; page <= pages; page += 1) {
      const data = await fetchPage(page);
      let accepted = 0;
      for (const raw of data) {
        if (!raw || typeof raw.id !== "string" || typeof raw.title !== "string") {
          continue;
        }
        const id = raw.id.trim();
        const title = raw.title.trim();
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        items.push({ id, title });
        accepted += 1;
      }
      console.log(`page ${page}        ${accepted} items`);
    }

    if (items.length === 0) fail("没有取到可翻译的标题");

    const ids = items.map((item) => item.id);
    const before = updatedAtMap(conn, ids);

    const startedAt = Date.now();
    const translations = await translate.translateTitles(items);
    const elapsedMs = Date.now() - startedAt;

    const after = updatedAtMap(conn, ids);
    let changed = 0;
    for (const id of ids) {
      if (!before.has(id) || before.get(id) !== after.get(id)) changed += 1;
    }

    const totalAfter = db.countNewsZh();
    const latestAfter = conn.prepare("SELECT MAX(updated_at) AS t FROM news_zh").get().t;

    console.log("");
    console.log(`translated    ${translations.size} / ${items.length}`);
    console.log(
      `new/changed   ${changed} 条写库（news_zh ${totalAfter} 行）${changed === 0 ? " · 全部缓存命中，未重复写库" : ""}`,
    );
    console.log(
      `updated_at    ${latestAfter ? new Date(latestAfter).toISOString() : "—"}`,
    );
    console.log(`elapsed       ${elapsedMs} ms`);

    const samples = items
      .filter((item) => translations.has(item.id))
      .slice(0, 3);
    if (samples.length > 0) {
      console.log("sample:");
      for (const item of samples) {
        console.log(`  ${item.id}  ${translations.get(item.id)}`);
      }
    }

    if (translations.size < items.length) {
      console.log(
        `\n注意：${items.length - translations.size} 条未翻译（无 provider、超时或限流），将保留英文。`,
      );
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});