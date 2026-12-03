#!/usr/bin/env node
/**
 * 教练履历回填（coaches / coach_seasons）——本机跑，1 req/s 串行。
 *
 * 干什么：对本地库里的球队逐个抓 `data/teams?id=…`，只取 `overview.coachHistory`
 * 和 `overview.lastLineupStats.coach`，落到 `.data/onefootball.db` 的
 *   coaches(id, name, country_code, country, updated_at)
 *   coach_seasons(coach_id, team_id, team_name, season, league_id, league_name,
 *                 win, draw, loss, ppg, win_pct, updated_at)
 * 之后 `/coach/[id]` 独立页完全离线渲染；球队页被浏览时也会惰性写入同一批表
 * （见 `lib/coachDb.ts` 的 `upsertTeamCoachHistory`）。
 *
 * 为什么单独写脚本：教练页需要「任意球队的任意教练」，只靠浏览球队页覆盖太慢；
 * 一次 team payload 就能拿到该队整条教练历史，成本只有 ~0.8 MB/队、1 队 1 请求。
 *
 * 选球队（默认）：
 *   - 只取五大联赛：47 英超 / 87 西甲 / 54 德甲 / 55 意甲 / 53 法甲，按该顺序取前
 *     `--onlyTop` 个（默认 5）；
 *   - 球队来自 `matches` 表 join（`teams.league_id` 不可靠：上游把大多数英超队写成
 *     了 EFL Cup 的 133），按队名排序；某个联赛本地还没有赛程时退回 `teams.league_id`。
 *
 * 断点续跑：成功处理过的球队写 meta `seedcoach:{teamId}`（value 是
 * `{"rows":N,"at":…}`），重跑直接跳过；`--force` 忽略断点。失败不写 meta，下次重试。
 *
 * 用法：
 *   node scripts/seed-coaches.mjs                        # 五大联赛全部球队（约 100 队）
 *   node scripts/seed-coaches.mjs --limit=2              # 只跑前 2 队（验证用）
 *   node scripts/seed-coaches.mjs --onlyTop=2            # 只跑英超 + 西甲
 *   node scripts/seed-coaches.mjs --leagueIds=47,55      # 指定联赛
 *   node scripts/seed-coaches.mjs --teamIds=9825,8456    # 指定球队（跳过联赛筛选）
 *   node scripts/seed-coaches.mjs --limit=0 --force      # 全量重刷
 *   node scripts/seed-coaches.mjs --db=/tmp/onefootball.db
 *
 * 限速：每次请求后 sleep 1000ms；403/429 退避 15s × 重试次数（最多 3 次），
 * 其它错误退避 2s × 重试次数；重试仍失败跳过该队（不写 meta），不影响后面的队。
 */

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, "").split("=");
    return [k, rest.join("=")];
  }),
);

const dbPath = path.resolve(args.get("db") ?? ".data/onefootball.db");
const force = args.has("force");

function positiveInt(raw, fallback) {
  const value = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** 五大联赛，按优先级排序；`--onlyTop=N` 取前 N 个。 */
const TOP_LEAGUE_IDS = [47, 87, 54, 55, 53];

/** 0 = 不限。默认全量（五大联赛全部约 100 队 × 1 req/s ≈ 2 分钟）。 */
const limit = (() => {
  const raw = Number.parseInt(args.get("limit") ?? "", 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 0;
})();

const onlyTop = Math.min(TOP_LEAGUE_IDS.length, positiveInt(args.get("onlyTop"), 5));

const explicitLeagueIds = (args.get("leagueIds") ?? "")
  .split(",")
  .map((s) => Number.parseInt(s.trim(), 10))
  .filter((n) => Number.isInteger(n) && n > 0);
const explicitTeamIds = (args.get("teamIds") ?? "")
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

// 与 lib/coachDb.ts 的惰性 DDL 保持一致（脚本可脱离 Next.js 单独跑）。
db.exec(`
CREATE TABLE IF NOT EXISTS coaches (
  id           INTEGER PRIMARY KEY,
  name         TEXT    NOT NULL,
  country_code TEXT,
  country      TEXT,
  updated_at   INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS coach_seasons (
  coach_id    INTEGER NOT NULL,
  team_id     INTEGER NOT NULL,
  team_name   TEXT,
  season      TEXT    NOT NULL,
  league_id   INTEGER,
  league_name TEXT,
  win         INTEGER,
  draw        INTEGER,
  loss        INTEGER,
  ppg         REAL,
  win_pct     REAL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (coach_id, team_id, season)
);
CREATE INDEX IF NOT EXISTS idx_coach_seasons_team ON coach_seasons(team_id);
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

const upsertCoach = db.prepare(`
  insert into coaches(id,name,country_code,country,updated_at) values(?,?,?,?,?)
  on conflict(id) do update set
    name         = excluded.name,
    country_code = coalesce(excluded.country_code, coaches.country_code),
    country      = coalesce(excluded.country, coaches.country),
    updated_at   = excluded.updated_at
`);

const upsertSeason = db.prepare(`
  insert into coach_seasons
    (coach_id,team_id,team_name,season,league_id,league_name,
     win,draw,loss,ppg,win_pct,updated_at)
  values(?,?,?,?,?,?,?,?,?,?,?,?)
  on conflict(coach_id,team_id,season) do update set
    team_name   = coalesce(excluded.team_name, coach_seasons.team_name),
    league_id   = coalesce(excluded.league_id, coach_seasons.league_id),
    league_name = coalesce(excluded.league_name, coach_seasons.league_name),
    win         = coalesce(excluded.win, coach_seasons.win),
    draw        = coalesce(excluded.draw, coach_seasons.draw),
    loss        = coalesce(excluded.loss, coach_seasons.loss),
    ppg         = coalesce(excluded.ppg, coach_seasons.ppg),
    win_pct     = coalesce(excluded.win_pct, coach_seasons.win_pct),
    updated_at  = excluded.updated_at
`);

/* ---------------------------- payload 抓取 ----------------------------- */

/** 抓一支球队的完整 payload；403/429 退避 15s × 重试次数，共 3 次。 */
async function getTeamPayload(teamId, tries = 3) {
  const url = `https://www.fotmob.com/api/data/teams?id=${teamId}`;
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
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === "object" && parsed.details && parsed.overview) {
          return { payload: parsed, rawBytes: text.length };
        }
        lastError = "unexpected payload (missing details/overview)";
        await sleep(1500 * (i + 1));
        continue;
      }
      lastError = `HTTP ${res.status}`;
      await sleep(
        res.status === 403 || res.status === 429 ? 15000 * (i + 1) : 2000 * (i + 1),
      );
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await sleep(2000 * (i + 1));
    }
  }
  return { error: lastError };
}

/* ----------------------------- payload 解析 ---------------------------- */

const isId = (v) => typeof v === "number" && Number.isInteger(v) && v > 0;
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * `overview.coachHistory` → 待入库行。
 * 上游 coachHistory 只有 (id,name,season,leagueId,leagueName,win,draw,loss,
 * pointsPerGame,winPercentage)；国籍仅在当前教练 `lastLineupStats.coach` 上，
 * 能对上 id 时才补。
 */
function buildCoachRows(payload) {
  const overview = payload?.overview ?? {};
  const history = Array.isArray(overview.coachHistory) ? overview.coachHistory : [];
  const current =
    overview.lastLineupStats && typeof overview.lastLineupStats === "object"
      ? overview.lastLineupStats.coach
      : null;
  const currentId = isId(current?.id) ? current.id : null;

  const rows = [];
  let skipped = 0;
  for (const item of history) {
    if (!item || typeof item !== "object") {
      skipped++;
      continue;
    }
    const id = item.id;
    const name = str(item.name);
    const season = str(item.season);
    if (!isId(id) || !name || !season) {
      skipped++;
      continue;
    }
    const isCurrent = currentId !== null && currentId === id;
    rows.push({
      id,
      name,
      season,
      leagueId: num(item.leagueId),
      leagueName: str(item.leagueName),
      win: num(item.win),
      draw: num(item.draw),
      loss: num(item.loss),
      ppg: num(item.pointsPerGame),
      winPct: num(item.winPercentage),
      countryCode: isCurrent ? str(current.countryCode) : null,
      country: isCurrent ? str(current.countryName) : null,
    });
  }
  return { rows, skipped };
}

/* ------------------------------ 选球队 ------------------------------ */

const teamStmt = db.prepare(`
  select distinct t.id as id, t.name as name
    from matches m
    join teams t on t.id in (m.home_id, m.away_id)
   where m.league_id = ?
   order by t.name
`);
const fallbackStmt = db.prepare(
  "select id, name from teams where league_id = ? order by name",
);
const teamByIdStmt = db.prepare("select id, name from teams where id = ?");

const leagueIds = explicitLeagueIds.length
  ? explicitLeagueIds
  : TOP_LEAGUE_IDS.slice(0, onlyTop);

/** 保持「联赛顺序 + 队名顺序」并跨联赛去重。 */
const picked = new Map();
if (explicitTeamIds.length) {
  for (const id of explicitTeamIds) {
    const row = teamByIdStmt.get(id);
    if (row) picked.set(row.id, row);
    else console.warn(`team not in db: ${id}`);
  }
} else {
  for (const leagueId of leagueIds) {
    let rows = teamStmt.all(leagueId);
    if (rows.length === 0) {
      rows = fallbackStmt.all(leagueId);
      if (rows.length > 0) {
        console.warn(`league ${leagueId}: no matches, fallback to teams.league_id`);
      }
    }
    for (const row of rows) {
      if (!picked.has(row.id)) picked.set(row.id, row);
    }
  }
}

let teams = [...picked.values()];
if (limit > 0) teams = teams.slice(0, limit);

const targetLabel = explicitTeamIds.length
  ? `teamIds=${explicitTeamIds.join(",")}`
  : `leagues=${leagueIds.join(",")}`;
console.log(
  `db=${dbPath} ${targetLabel} teams=${teams.length}${limit > 0 ? ` (limit=${limit})` : ""}` +
    `${force ? " force" : ""}`,
);

/* ------------------------------ 主循环 ------------------------------ */

const started = Date.now();
let processed = 0;
let skipped = 0;
let failed = 0;
let coachesWritten = 0;
let seasonRowsWritten = 0;
let rawBytes = 0;

for (let i = 0; i < teams.length; i++) {
  const team = teams[i];
  const label = `${team.id} ${team.name}`;
  const metaKey = `seedcoach:${team.id}`;

  if (!force && getMeta(metaKey) !== null) {
    skipped++;
    continue;
  }

  const result = await getTeamPayload(team.id);
  if (result.error) {
    failed++;
    console.log(`FAIL ${label} · ${result.error} (${failed} failed)`);
    await sleep(8000);
    continue;
  }

  const { rows, skipped: dropped } = buildCoachRows(result.payload);
  const teamName =
    str(result.payload?.details?.name) ?? team.name ?? null;
  const updatedAt = Date.now();
  const coachIds = new Set(rows.map((r) => r.id));

  db.exec("begin immediate");
  try {
    for (const row of rows) {
      upsertCoach.run(
        row.id,
        row.name,
        row.countryCode,
        row.country,
        updatedAt,
      );
      upsertSeason.run(
        row.id,
        team.id,
        teamName,
        row.season,
        row.leagueId,
        row.leagueName,
        row.win,
        row.draw,
        row.loss,
        row.ppg,
        row.winPct,
        updatedAt,
      );
    }
    setMeta(metaKey, JSON.stringify({ rows: rows.length, at: updatedAt }));
    db.exec("commit");
  } catch (err) {
    db.exec("rollback");
    failed++;
    console.log(`ERROR ${label}: ${String(err).slice(0, 160)}`);
    await sleep(2000);
    continue;
  }

  processed++;
  coachesWritten += coachIds.size;
  seasonRowsWritten += rows.length;
  rawBytes += result.rawBytes;

  const elapsed = Math.round((Date.now() - started) / 1000);
  console.log(
    `[${i + 1}/${teams.length}] ${label} · ${Math.round(result.rawBytes / 1024)} KB → ` +
      `coaches +${coachIds.size} coach_seasons +${rows.length}` +
      `${dropped > 0 ? ` (invalid ${dropped})` : ""}` +
      ` · done=${processed} skipped=${skipped} failed=${failed} ${elapsed}s`,
  );
  await sleep(1000);
}

const coachesCount = db.prepare("select count(*) c from coaches").get().c;
const seasonsCount = db.prepare("select count(*) c from coach_seasons").get().c;
const teamCount = db.prepare("select count(distinct team_id) c from coach_seasons").get().c;

console.log(
  JSON.stringify({
    db: dbPath,
    leagues: explicitTeamIds.length ? null : leagueIds,
    teams: teams.length,
    processed,
    skipped,
    failed,
    coachesWritten,
    seasonRowsWritten,
    coaches: coachesCount,
    coachSeasons: seasonsCount,
    teamsCovered: teamCount,
    rawBytes,
    elapsedSec: Math.round((Date.now() - started) / 1000),
  }),
);
