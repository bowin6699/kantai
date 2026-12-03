#!/usr/bin/env node
/**
 * 球场 / 裁判档案回填（venues / referees / match_meta）——本机跑，1 req/s 串行。
 *
 * 干什么：上游 FotMob 没有球场/裁判接口，唯一来源是每场比赛详情的
 * `data/matchDetails?matchId=…` → `content.matchFacts.infoBox`：
 *   Stadium = {name, city, country, lat, long, capacity, surface}（没有 id，按名称+城市去重）
 *   Referee = {id, text, countryCode, country, imgUrl, leagueId, leagueName, stats}
 * 本脚本从本地 `matches` 里挑「已完赛（FT）且还没有 match_meta」的比赛，抓详情、
 * 调 `lib/venueDb.ts` 的 `upsertMatchMeta()` 写进 `.data/onefootball.db`，供
 * `/stadium/{id}`、`/referee/{id}` 两个独立页和比赛页「关于比赛」块的链接使用。
 *
 * 为什么不在服务器上跑：和 seed-fixtures-local 一样，连续抓会被 CloudFront 403；
 * 回填完把 `.data/onefootball.db` rsync 回服务器即可（本脚本只写本地库）。
 *
 * 断点续跑 / 幂等：
 *   - 已经写进 `match_meta` 的比赛默认不再抓（除非 `--matchIds=… --force`）；
 *   - 每场成功后写 meta `seedvenue:{matchId}`（值含 venueId/refereeId）；
 *   - 抓取失败写 meta `seedvenue:err:{matchId}` 并跳过，不让整批任务卡死。
 *
 * 选场顺序：`utc_time DESC`（最近的比赛优先），并过滤掉 `utc_time` 在未来的
 * 脏数据（库里存在少量「已 FT 但时间是未来」的记录）。
 *
 * 用法：
 *   node scripts/seed-venues.mjs --limit=3                    # 验证用：只回填 3 场
 *   node scripts/seed-venues.mjs --matchIds=5836932,5795512   # 指定比赛（验证某球场/裁判）
 *   node scripts/seed-venues.mjs --onlyTop=5 --limit=20       # 只从已完赛场次最多的前 5 个联赛里取
 *   node scripts/seed-venues.mjs --db=/tmp/onefootball.db     # 指定库
 *   node scripts/seed-venues.mjs --matchIds=5836932 --force   # 重抓已建档的比赛
 *
 * 限速：每个请求后至少 sleep 1000ms；403/429 退避 15s，最多重试 3 次。
 *
 * 注意：本脚本只做小样本验证/增量回填，不要一次性全量跑（4 万场 FT × 1 req/s ≈ 11 小时）。
 *
 * 实现说明：`lib/db.ts` / `lib/venueDb.ts` 通过 Node 的 TypeScript type-stripping
 * 直接加载（和 scripts/db-smoke.mjs 相同思路）——先复制成 `.mts` 再 import，避免
 * 「package.json 没有 type: module」时 Node 对 `.ts` 重新探测模块类型打警告；
 * `venueDb.ts` 里的 `from "./db"` 会被改写为 `from "./db.mts"`。除这一处改单引号
 * 外与原文件逐字节一致，所以脚本用的就是站点同一套建表/upsert 逻辑。
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(repoRoot);

const FM_ORIGIN = "https://www.fotmob.com";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REQUEST_INTERVAL_MS = 1000;
const BACKOFF_MS = 15000;
const MAX_ATTEMPTS = 3;

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, "").split("=");
    return [k, rest.join("=")];
  }),
);

const dbPath = path.resolve(args.get("db") ?? ".data/onefootball.db");
const limit = Math.min(200, positiveInt(args.get("limit"), 3));
const onlyTop = Math.min(200, positiveInt(args.get("onlyTop"), 0));
const force = args.has("force");
const explicitIds = (args.get("matchIds") ?? "")
  .split(",")
  .map((s) => Number.parseInt(s.trim(), 10))
  .filter((n) => Number.isInteger(n) && n > 0);

function positiveInt(raw, fallback) {
  const value = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(dbPath)) {
  console.error(`db not found: ${dbPath}`);
  process.exit(1);
}

// ---- 加载站点同一套 SQLite 逻辑（见文件头「实现说明」）----------------------
process.env.ONEFOOTBALL_DB = dbPath;

const mirrorDir = fs.mkdtempSync(path.join(os.tmpdir(), "onefootball-seed-venues-"));
const mirror = (name, source, rewrite = (s) => s) => {
  const target = path.join(mirrorDir, `${name}.mts`);
  fs.writeFileSync(target, rewrite(fs.readFileSync(path.join(repoRoot, "lib", source), "utf8")));
  return pathToFileURL(target).href;
};

let db = null;
let venueDb = null;

try {
  const dbUrl = mirror("db", "db.ts");
  const venueDbUrl = mirror("venueDb", "venueDb.ts", (source) =>
    source.replace(/from "\.\/db"/g, 'from "./db.mts"'),
  );
  db = await import(dbUrl);
  venueDb = await import(venueDbUrl);
  venueDb.initVenueDb();

  // ---- 选场 ---------------------------------------------------------------
  /** @type {{id:number, utc_time:string|null, league_name:string|null}[]} */
  let candidates = [];

  if (explicitIds.length > 0) {
    const picked = explicitIds.slice(0, limit);
    const placeholders = picked.map(() => "?").join(",");
    const rows = db
      .getDb()
      .prepare(
        `SELECT m.id, m.utc_time, l.name AS league_name
           FROM matches m
           LEFT JOIN leagues l ON l.id = m.league_id
          WHERE m.id IN (${placeholders})
          ORDER BY m.utc_time DESC`,
      )
      .all(...picked);
    const known = new Set(rows.map((r) => r.id));
    for (const id of picked) {
      if (!known.has(id)) console.warn(`[跳过] match ${id} 不在本地 matches 表里`);
    }
    candidates = rows;
  } else {
    const topLeagueFilter =
      onlyTop > 0
        ? `AND m.league_id IN (
             SELECT league_id FROM matches
              WHERE status = 'FT'
              GROUP BY league_id
              ORDER BY COUNT(*) DESC
              LIMIT ?
           )`
        : "";
    const params = onlyTop > 0 ? [onlyTop, limit] : [limit];
    candidates = db
      .getDb()
      .prepare(
        `SELECT m.id, m.utc_time, l.name AS league_name
           FROM matches m
           LEFT JOIN match_meta mm ON mm.match_id = m.id
           LEFT JOIN leagues l ON l.id = m.league_id
          WHERE m.status = 'FT'
            AND mm.match_id IS NULL
            AND m.utc_time IS NOT NULL
            AND m.utc_time <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
            ${topLeagueFilter}
          ORDER BY m.utc_time DESC
          LIMIT ?`,
      )
      .all(...params);
  }

  if (candidates.length === 0) {
    console.log(`没有待回填的比赛（db: ${dbPath}${onlyTop ? `，onlyTop=${onlyTop}` : ""}）。`);
    console.log("已有档案：venues=" + venueDb.countVenues() + " referees=" + venueDb.countReferees());
  } else {
    // ---- 逐场抓取 + 落库 -------------------------------------------------
    let written = 0;
    let skipped = 0;
    let failed = 0;

    console.log(`球场/裁判档案回填：${candidates.length} 场，库 ${dbPath}`);
    for (let i = 0; i < candidates.length; i += 1) {
      const { id, utc_time, league_name } = candidates[i];
      const head = `[${i + 1}/${candidates.length}] match ${id}${league_name ? ` · ${league_name}` : ""}${utc_time ? ` · ${utc_time}` : ""}`;

      // 幂等：已有 match_meta 或成功 meta 的场次默认跳过（--force 可重抓）。
      const hasMeta =
        db.getDb().prepare("SELECT 1 AS x FROM match_meta WHERE match_id = ?").get(id) !== undefined;
      const done = db.getMeta(`seedvenue:${id}`) !== null;
      if (!force && (hasMeta || done)) {
        console.log(`${head}\n      ↷ 已有档案，跳过`);
        skipped += 1;
        continue;
      }

      try {
        const payload = await fetchMatchDetails(id);
        const infoBox = payload?.content?.matchFacts?.infoBox ?? null;
        const stadium = infoBox?.Stadium ?? null;
        const referee = infoBox?.Referee ?? null;
        const refs = venueDb.upsertMatchMeta(id, stadium, referee);

        db.setMeta(
          `seedvenue:${id}`,
          JSON.stringify({
            venueId: refs.venueId,
            refereeId: refs.refereeId,
            at: new Date().toISOString(),
          }),
        );
        written += 1;

        const venueText =
          refs.venueId === null
            ? "球场：上游缺失"
            : `球场：${stadium?.name ?? "?"}${stadium?.city ? ` / ${stadium.city}` : ""}（venue#${refs.venueId}）`;
        const refereeText =
          refs.refereeId === null
            ? "裁判：上游缺失"
            : `裁判：${referee?.text ?? "?"}（referee#${refs.refereeId}）`;
        console.log(`${head}\n      ✓ ${venueText} · ${refereeText}`);
      } catch (err) {
        failed += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.log(`${head}\n      ! 失败：${message}（写 meta seedvenue:err:${id} 后跳过）`);
        db.setMeta(`seedvenue:err:${id}`, JSON.stringify({ message, at: new Date().toISOString() }));
      }

      if (i < candidates.length - 1) await sleep(REQUEST_INTERVAL_MS);
    }

    console.log("");
    console.log(
      `完成：写入 ${written} 场，跳过 ${skipped} 场（已有档案），失败 ${failed} 场`,
    );
    console.log(
      `本地档案：venues=${venueDb.countVenues()} referees=${venueDb.countReferees()}（match_meta 关联 ${db.getDb().prepare("SELECT COUNT(*) AS n FROM match_meta").get().n} 场）`,
    );
  }
} finally {
  try {
    if (db) db.closeDb();
  } catch {
    /* 关闭失败不影响退出码 */
  }
  fs.rmSync(mirrorDir, { recursive: true, force: true });
}

// ---- 上游请求 -------------------------------------------------------------

/**
 * 抓一场比赛的详情，1 req/s 的节奏由调用方控制；本函数只负责 403/429 退避。
 * @param {number} matchId
 */
async function fetchMatchDetails(matchId) {
  const url = `${FM_ORIGIN}/api/data/matchDetails?matchId=${matchId}`;
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          Accept: "application/json",
          "Accept-Language": "en-US,en;q=0.9",
          Referer: "https://www.fotmob.com/",
        },
        cache: "no-store",
      });

      if (res.status === 403 || res.status === 429) {
        lastError = new Error(`HTTP ${res.status}（被限流）`);
        console.warn(`      ${res.status} 限流，退避 ${BACKOFF_MS / 1000}s 第 ${attempt}/${MAX_ATTEMPTS} 次`);
        await sleep(BACKOFF_MS);
        continue;
      }
      if (res.status >= 500) {
        lastError = new Error(`HTTP ${res.status}`);
        console.warn(`      ${res.status}，退避 ${BACKOFF_MS / 1000}s 第 ${attempt}/${MAX_ATTEMPTS} 次`);
        await sleep(BACKOFF_MS);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      return await res.json();
    } catch (err) {
      lastError = err;
      if (attempt >= MAX_ATTEMPTS) break;
      console.warn(`      请求出错：${err instanceof Error ? err.message : err}，退避重试`);
      await sleep(BACKOFF_MS);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? "未知错误"));
}
