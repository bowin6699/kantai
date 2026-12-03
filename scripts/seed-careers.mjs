#!/usr/bin/env node
/**
 * 球员生涯数据回填（player_career）——本机跑，1–2 req/s 串行。
 *
 * 干什么：对本地库里的球员逐个抓 `data/playerData?id=…`，只保留球员页生涯 tab
 * 真正渲染的字段（见 `lib/careerPayload.mjs`），压缩后写入
 * `.data/onefootball.db` 的 player_career：
 *
 *   player_career(player_id INTEGER PRIMARY KEY, name TEXT, payload TEXT, updated_at INTEGER)
 *
 * 之后球员页被浏览时也会惰性写入同一张表（`app/players/[id]/[[...tab]]/page.tsx`），
 * 上游取不到数据时页面退化为「本地存档」。脚本用于把常用球员提前铺好。
 *
 * 选球员（默认）：五大联赛比赛里出现过的球队，其 `players.team_id` 下的球员，
 * 按 id 升序；某联赛本地还没有赛程时退回 `teams.league_id`。
 *
 * 断点续跑：成功处理过的球员写 meta `seedpc:{playerId}`（value 是
 * `{"size":…,"decodedBytes":…,"at":…}`），重跑直接跳过；`--force` 忽略断点。
 * 库里已有 player_career 行的球员默认也跳过（页面浏览可能已经写过）。
 *
 * 用法：
 *   node scripts/seed-careers.mjs --limit=150        # 前 150 名（验证 / 小规模回填）
 *   node scripts/seed-careers.mjs                    # 五大联赛全部球员
 *   node scripts/seed-careers.mjs --ids=46469,148830 # 指定球员
 *   node scripts/seed-careers.mjs --leagueIds=47     # 只取英超相关球队的球员
 *   node scripts/seed-careers.mjs --limit=50 --force # 重刷
 *   node scripts/seed-careers.mjs --db=/tmp/onefootball.db
 *
 * 限速：单并发，每次请求后 sleep ≥1000ms（`--gap=` 可调，lead 要求与榜单回填
 * 合计不超过 2 req/s）；403/429 立即暂停 10 分钟再续（`--pause=` 可调，断点保留），
 * 其它错误退避 2s × 重试次数；重试仍失败跳过该球员（不写 meta）。
 */

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import {
  careerPayloadJsonBytes,
  encodeCareerPayload,
  slimCareer,
} from "../lib/careerPayload.mjs";

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, "").split("=");
    return [k, rest.join("=")];
  }),
);

const dbPath = path.resolve(args.get("db") ?? ".data/onefootball.db");
const force = args.has("force");
const REFRESH = args.get("refresh") === "1";

function positiveInt(raw, fallback) {
  const value = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** 五大联赛，按优先级排序；`--onlyTop=N` 取前 N 个。 */
const TOP_LEAGUE_IDS = [47, 87, 54, 55, 53];

/** 0 = 不限。默认全量（五大联赛全部球员，按 id 升序）。 */
const limit = (() => {
  const raw = Number.parseInt(args.get("limit") ?? "", 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 0;
})();

const onlyTop = Math.min(TOP_LEAGUE_IDS.length, positiveInt(args.get("onlyTop"), 5));
const offset = Math.max(0, Number.parseInt(args.get("offset") ?? "", 10) || 0);

/** 每次请求间隔（毫秒）：lead 要求单并发、≥1s，与榜单回填合计不超过 2 req/s。 */
const REQUEST_GAP_MS = Math.max(1000, positiveInt(args.get("gap"), 1000));
/** 403/429 时暂停再续：lead 要求立刻停 10 分钟，断点会保留。 */
const RATE_LIMIT_PAUSE_MS = Math.max(60_000, positiveInt(args.get("pause"), 600_000));
/** 选人来源：league=players JOIN teams（五大联赛球队）；matches=比赛球队（含历史队）。 */
const source = (args.get("source") ?? "league").toLowerCase();

const explicitLeagueIds = (args.get("leagueIds") ?? "")
  .split(",")
  .map((s) => Number.parseInt(s.trim(), 10))
  .filter((n) => Number.isInteger(n) && n > 0);
const explicitPlayerIds = (args.get("ids") ?? "")
  .split(",")
  .map((s) => Number.parseInt(s.trim(), 10))
  .filter((n) => Number.isInteger(n) && n > 0);

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(dbPath)) {
  console.error(`db not found: ${dbPath}`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath);
db.exec("PRAGMA busy_timeout = 8000");

// 与 lib/careerDb.ts 的惰性 DDL 保持一致（脚本可脱离 Next.js 单独跑）。
db.exec(`
CREATE TABLE IF NOT EXISTS player_career (
  player_id  INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  payload    TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);
`);

/* ------------------------------- SQL ---------------------------------- */

const getMeta = (k) =>
  db.prepare("select value from meta where key = ?").get(k)?.value ?? null;
const setMeta = (k, v) =>
  db
    .prepare(
      "insert into meta(key,value) values(?,?) on conflict(key) do update set value=excluded.value",
    )
    .run(k, String(v));

const upsertCareer = db.prepare(`
  insert into player_career(player_id,name,payload,updated_at) values(?,?,?,?)
  on conflict(player_id) do update set
    name       = excluded.name,
    payload    = excluded.payload,
    updated_at = excluded.updated_at
`);
const careerExists = db.prepare("select 1 as one from player_career where player_id = ?");

/* ------------------------------ 选球员 ------------------------------- */

const leagueIds = explicitLeagueIds.length
  ? explicitLeagueIds
  : TOP_LEAGUE_IDS.slice(0, onlyTop);

/** 先找出这些联赛的球队（与 seed-coaches 相同的 matches join），再取球员。 */
const teamStmt = db.prepare(`
  select distinct t.id as id
    from matches m
    join teams t on t.id in (m.home_id, m.away_id)
   where m.league_id = ?
`);
const teamFallbackStmt = db.prepare("select id from teams where league_id = ?");
const playersByTeamStmt = db.prepare(
  "select id, name from players where team_id = ? order by id",
);
const playerByIdStmt = db.prepare("select id, name from players where id = ?");

let players = [];
if (explicitPlayerIds.length) {
  for (const id of explicitPlayerIds) {
    const row = playerByIdStmt.get(id);
    if (row) players.push(row);
    else console.warn(`player not in db: ${id}`);
  }
} else {
  const teamIds = new Set();
  for (const leagueId of leagueIds) {
    let rows;
    if (source === "matches") {
      // 比赛里出现过的球队（含降级队 / 历史队，覆盖多）
      rows = teamStmt.all(leagueId);
      if (rows.length === 0) {
        rows = teamFallbackStmt.all(leagueId);
        if (rows.length > 0) {
          console.warn(`league ${leagueId}: no matches, fallback to teams.league_id`);
        }
      }
    } else {
      // lead 约定：players JOIN teams，按 teams.league_id 圈定五大联赛球队
      rows = teamFallbackStmt.all(leagueId);
    }
    for (const row of rows) teamIds.add(row.id);
  }
  const seen = new Set();
  for (const teamId of teamIds) {
    for (const row of playersByTeamStmt.all(teamId)) {
      if (!seen.has(row.id)) {
        seen.add(row.id);
        players.push(row);
      }
    }
  }
  players.sort((a, b) => a.id - b.id);
}

if (offset > 0) players = players.slice(offset);
if (limit > 0) players = players.slice(0, limit);

const targetLabel = explicitPlayerIds.length
  ? `ids=${explicitPlayerIds.join(",")}`
  : `leagues=${leagueIds.join(",")}`;
console.log(
  `db=${dbPath} ${targetLabel} source=${source} players=${players.length}` +
    `${limit > 0 ? ` (limit=${limit})` : ""}${offset > 0 ? ` offset=${offset}` : ""}` +
    ` gap=${REQUEST_GAP_MS}ms` +
    `${force ? " force" : ""}${REFRESH ? " refresh" : ""}`,
);

/* ---------------------------- payload 抓取 ----------------------------- */

/** 403/429 计数（lead 要求日志可追踪；遇限流立即停 10 分钟再续）。 */
let rateLimitHits = 0;
let serverErrors = 0;

/** 抓一名球员的 playerData；403/429 暂停 10 分钟，5xx/网络错误退避后重试，共 3 次。 */
async function getPlayerPayload(playerId, tries = 3) {
  const url = `https://www.fotmob.com/api/data/playerData?id=${playerId}`;
  let lastError = "unknown";

  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          Accept: "application/json, text/plain, */*",
          Referer: "https://www.fotmob.com/",
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const text = await res.text();
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch {
          lastError = "unexpected payload (invalid JSON)";
          await sleep(1500 * (i + 1));
          continue;
        }
        // 未知 / 非法 id 上游返回 null（不是 404），不可重试
        if (parsed === null || typeof parsed === "undefined") {
          return { error: "empty payload (null)" };
        }
        if (typeof parsed !== "object" || typeof parsed.id !== "number") {
          lastError = "unexpected payload (missing id)";
          await sleep(1500 * (i + 1));
          continue;
        }
        return { payload: parsed, rawBytes: text.length };
      }
      lastError = `HTTP ${res.status}`;
      if (res.status === 403 || res.status === 429) {
        rateLimitHits += 1;
        console.warn(
          `RATE_LIMIT HTTP ${res.status} player=${playerId} · 暂停 ` +
            `${Math.round(RATE_LIMIT_PAUSE_MS / 1000)}s 再续`,
        );
        await sleep(RATE_LIMIT_PAUSE_MS);
      } else {
        if (res.status >= 500) serverErrors += 1;
        await sleep(2000 * (i + 1));
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await sleep(2000 * (i + 1));
    }
  }
  return { error: lastError };
}

/* ------------------------------ 主循环 ------------------------------ */

const started = Date.now();
let processed = 0;
let skipped = 0;
let failed = 0;
let rawBytes = 0;
let slimBytes = 0;
let decodedBytesTotal = 0;
const failures = [];

for (let i = 0; i < players.length; i++) {
  const player = players[i];
  const label = `${player.id} ${player.name}`;
  const metaKey = `seedpc:${player.id}`;

  if (!force && !REFRESH && (getMeta(metaKey) !== null || careerExists.get(player.id))) {
    skipped++;
    continue;
  }

  const result = await getPlayerPayload(player.id);
  if (result.error) {
    failed++;
    failures.push({ playerId: player.id, error: result.error });
    console.log(`FAIL ${label} · ${result.error} (${failed} failed)`);
    await sleep(8000);
    continue;
  }

  let encoded;
  let decodedBytes;
  try {
    const slim = slimCareer(result.payload);
    encoded = encodeCareerPayload(slim);
    decodedBytes = careerPayloadJsonBytes(slim);
  } catch (err) {
    failed++;
    failures.push({ playerId: player.id, error: String(err) });
    console.log(`ERROR ${label}: ${String(err).slice(0, 160)}`);
    await sleep(2000);
    continue;
  }

  const name = typeof result.payload.name === "string" && result.payload.name.trim()
    ? result.payload.name.trim()
    : String(player.id);
  const updatedAt = Date.now();

  db.exec("begin immediate");
  try {
    upsertCareer.run(player.id, name, encoded, updatedAt);
    setMeta(metaKey, JSON.stringify({ size: encoded.length, decodedBytes, at: updatedAt }));
    db.exec("commit");
  } catch (err) {
    db.exec("rollback");
    failed++;
    failures.push({ playerId: player.id, error: String(err) });
    console.log(`ERROR ${label}: ${String(err).slice(0, 160)}`);
    await sleep(2000);
    continue;
  }

  processed++;
  rawBytes += result.rawBytes;
  slimBytes += encoded.length;
  decodedBytesTotal += decodedBytes;

  const elapsed = Math.round((Date.now() - started) / 1000);
  console.log(
    `[${i + 1}/${players.length}] ${label} · ${Math.round(result.rawBytes / 1024)} KB → ` +
      `${(encoded.length / 1024).toFixed(1)} KB (json ${(decodedBytes / 1024).toFixed(1)} KB)` +
      ` · done=${processed} skipped=${skipped} failed=${failed} ${elapsed}s`,
  );
  await sleep(REQUEST_GAP_MS);
}

const stats = db
  .prepare(
    "select count(*) as n, avg(length(payload)) as avg_len, max(length(payload)) as max_len, sum(length(payload)) as total_len from player_career",
  )
  .get();

console.log(
  JSON.stringify({
    db: dbPath,
    leagues: explicitPlayerIds.length ? null : leagueIds,
    players: players.length,
    processed,
    skipped,
    failed,
    rawBytes,
    slimBytes,
    decodedBytes: decodedBytesTotal,
    playerCareer: {
      count: stats?.n ?? 0,
      avgBytes: stats?.avg_len ? Math.round(stats.avg_len * 10) / 10 : 0,
      maxBytes: stats?.max_len ?? 0,
      totalBytes: stats?.total_len ?? 0,
    },
    failures: failures.slice(0, 20),
    rateLimitHits,
    serverErrors,
    requestGapMs: REQUEST_GAP_MS,
    elapsedSec: Math.round((Date.now() - started) / 1000),
  }),
);

