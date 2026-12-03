#!/usr/bin/env node
/**
 * 历史赛季回填（league_seasons）——本机跑，1 req/s 串行。
 *
 * 干什么：对 `leagues` 表里「有赛程的联赛」（按 matches 数量降序，默认前 60 个）各抓
 * 最近 N 个已完整结束赛季的 `data/leagues?id=…&season=…` 响应，**只抽积分榜**存进
 * `.data/onefootball.db` 的 `league_seasons(league_id, season, payload, updated_at)`。
 *
 * 为什么只存积分榜：上游整份 payload 里有 380–3800 场赛程（0.8–3 MB/条），而赛程本来
 * 就在 `matches` 表里；整份存会让 100 联赛 × 20 赛季膨胀到 ~6 GB。瘦身后每条约
 * 10–35 KB（去掉只对当季有意义的 teamForm 后），同样规模只有几十 MB。
 *
 * 存进去的 payload 形如：
 *   {"season":"2025/2026","table":<上游 table 字段（去掉 teamForm）>,
 *    "legend":<图例>,"selectedSeason":"2025/2026"}
 *
 * 断点续跑：已入库且是瘦身格式的 (league, season) 直接跳过；成功后写 meta
 * `seedhs:{id}:{season}`。旧版整份 payload 会被识别为「未回填」并重新抓取覆盖
 * （库里如果还有胖数据，重跑本脚本即可逐条换成瘦身格式）。
 *
 * 为什么不占服务器出口 IP：和 seed-fixtures-local 一样，阿里云出口连续抓几十分钟
 * 会被 CloudFront 403；回填完把 `.data/onefootball.db` rsync 回服务器即可。
 *
 * 用法：
 *   node scripts/seed-history.mjs                                   # 默认前 60 联赛 × 2 赛季（小样本）
 *   node scripts/seed-history.mjs --onlyTop=60 --maxSeasons=20      # 正式回填（约 1200 个赛季）
 *   node scripts/seed-history.mjs --leagues=3 --maxSeasons=20       # 老写法，等价 --onlyTop=3
 *   node scripts/seed-history.mjs --leagueIds=47,55 --maxSeasons=3  # 指定联赛（验证用）
 *   node scripts/seed-history.mjs --db=/tmp/onefootball.db          # 指定库
 *
 * 限速：每次请求后 sleep 1000ms；403/429 退避 15s × 重试次数（最多 3 次）。
 * 重试仍失败写 meta `seedhs:err:{id}:{season}`（跳过去处理下一个，不让整夜任务卡死）。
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
const FIRST_SEASON = 2005;

function positiveInt(raw, fallback) {
  const value = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** 默认只回填按赛程数排序的前 60 个联赛；`--leagues=` 保留为老写法别名。 */
const onlyTop = Math.min(
  1000,
  positiveInt(args.get("onlyTop") ?? args.get("leagues"), 60),
);
const maxSeasons = Math.min(30, positiveInt(args.get("maxSeasons"), 2));
const explicitIds = (args.get("leagueIds") ?? "")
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
// 与 lib/db.ts 的懒建表保持同一 DDL（脚本可以脱离 Next.js 单独跑）。
db.exec(`
CREATE TABLE IF NOT EXISTS league_seasons (
  league_id  INTEGER NOT NULL,
  season     TEXT    NOT NULL,
  payload    TEXT    NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (league_id, season)
)`);

const getMeta = (k) =>
  db.prepare("select value from meta where key = ?").get(k)?.value ?? null;
const setMeta = (k, v) =>
  db
    .prepare(
      "insert into meta(key,value) values(?,?) on conflict(key) do update set value=excluded.value",
    )
    .run(k, String(v));
const getSeason = db.prepare(
  "select payload from league_seasons where league_id = ? and season = ?",
);
const upsertSeason = db.prepare(`
  insert into league_seasons(league_id,season,payload,updated_at) values(?,?,?,?)
  on conflict(league_id,season) do update set
    payload = excluded.payload,
    updated_at = excluded.updated_at
`);

/**
 * 推最近一个已完整结束的赛季：
 *  - 跨年联赛（欧洲主流）：存储格式带 `/`，7 月起是 y/y+1，1–6 月是 y-1/y；
 *  - 自然年联赛（MLS / 巴西 / 北欧）：当年赛季还没结束，上一个完整赛季是去年。
 * 存储的 `leagues.season` 只用来判断格式，年份一律按当天日期算，避免 season 陈旧。
 */
function lastCompleteSeason(storedSeason) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const season = (storedSeason ?? "").trim();
  const slash = season.includes("/");

  if (!season) return { slash: true, start: month >= 7 ? year - 1 : year - 2 };
  if (slash) return { slash: true, start: (month >= 7 ? year : year - 1) - 1 };
  return { slash: false, start: year - 1 };
}

/** 「(联赛, 赛季)」任务列表：有赛程的联赛优先，赛季从新到旧。 */
function buildPairs(leagues) {
  const pairs = [];
  for (const league of leagues) {
    const target = lastCompleteSeason(league.season);
    let count = 0;
    for (let start = target.start; start >= FIRST_SEASON && count < maxSeasons; start--) {
      pairs.push({
        leagueId: league.id,
        name: league.name,
        season: target.slash ? `${start}/${start + 1}` : String(start),
      });
      count++;
    }
  }
  return pairs;
}

/** 是否是当前代码写入的瘦身 payload（旧版整份响应没有顶层 season）。 */
function isSlimPayload(raw, season) {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw);
    return (
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      parsed.season === season &&
      Object.prototype.hasOwnProperty.call(parsed, "table")
    );
  } catch {
    return false;
  }
}

/** 上游整份 payload → 瘦身 payload：只留 quota 榜 / 图例 / 赛季 id，去掉 teamForm。 */
function buildSlim(season, payload) {
  const rawTable = payload?.table;
  const groups = Array.isArray(rawTable) ? rawTable : rawTable ? [rawTable] : [];

  const dropTeamForm = (group) => {
    if (!group || typeof group !== "object" || Array.isArray(group)) return group;
    const rest = {};
    for (const [key, value] of Object.entries(group)) {
      if (key !== "teamForm") rest[key] = value;
    }
    return rest;
  };

  const table = Array.isArray(rawTable)
    ? rawTable.map(dropTeamForm)
    : rawTable
      ? dropTeamForm(rawTable)
      : null;

  const firstGroup = groups[0];
  const groupData =
    firstGroup && typeof firstGroup === "object" ? firstGroup.data : null;
  const nestedTables = groupData?.tables;
  const firstNested =
    Array.isArray(nestedTables) &&
    nestedTables[0] &&
    typeof nestedTables[0] === "object"
      ? nestedTables[0]
      : null;

  const legend =
    groupData?.legend ?? firstNested?.legend ?? payload?.legend ?? null;
  const selectedSeason =
    typeof payload?.details?.selectedSeason === "string"
      ? payload.details.selectedSeason
      : null;

  return JSON.stringify({ season, table, legend, selectedSeason });
}

/** 抓一个赛季的完整 payload；403/429 退避 15s，其它错误小退避，共 3 次。 */
async function getSeasonPayload(leagueId, season, tries = 3) {
  const url = `https://www.fotmob.com/api/data/leagues?id=${leagueId}&season=${encodeURIComponent(season)}`;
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
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) {
        const text = await res.text();
        const parsed = JSON.parse(text);
        if (
          parsed &&
          typeof parsed === "object" &&
          parsed.details &&
          typeof parsed.details === "object"
        ) {
          return { payload: parsed, rawBytes: text.length };
        }
        lastError = "unexpected payload (missing details)";
        await sleep(1500 * (i + 1));
        continue;
      }
      lastError = `HTTP ${res.status}`;
      await sleep(
        res.status === 403 || res.status === 429 ? 15000 * (i + 1) : 1500 * (i + 1),
      );
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await sleep(2000 * (i + 1));
    }
  }
  return { error: lastError };
}

/* ------------------------------ 选联赛 ------------------------------ */

const rows = db
  .prepare(
    `select l.id as id, l.name as name, l.season as season, count(m.id) as n
       from leagues l
       left join matches m on m.league_id = l.id
      group by l.id
      order by n desc, l.id asc`,
  )
  .all();

let leagues;
if (explicitIds.length) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  leagues = explicitIds.map((id) => byId.get(id)).filter(Boolean);
  const missing = explicitIds.filter((id) => !byId.has(id));
  if (missing.length) console.warn(`leagues not in db: ${missing.join(",")}`);
} else {
  leagues = rows.slice(0, onlyTop);
}

const pairs = buildPairs(leagues);
console.log(
  `db=${dbPath} leagues=${leagues.length} maxSeasons=${maxSeasons} pairs=${pairs.length}`,
);

/* ------------------------------ 主循环 ------------------------------ */

const started = Date.now();
let saved = 0;
let skipped = 0;
let failed = 0;
let rawBytes = 0;
let slimBytes = 0;

for (let i = 0; i < pairs.length; i++) {
  const pair = pairs[i];
  const label = `${pair.leagueId} ${pair.name} ${pair.season}`;
  const metaKey = `seedhs:${pair.leagueId}:${pair.season}`;

  // 以「库里是不是瘦身 payload」为准；旧的整份 payload 会被当成未回填重新抓。
  const existing = getSeason.get(pair.leagueId, pair.season)?.payload;
  if (isSlimPayload(existing, pair.season)) {
    if (getMeta(metaKey) !== "1") setMeta(metaKey, "1");
    skipped++;
    continue;
  }

  const result = await getSeasonPayload(pair.leagueId, pair.season);
  if (!result.payload) {
    failed++;
    setMeta(`seedhs:err:${pair.leagueId}:${pair.season}`, result.error ?? "unknown");
    console.log(`FAIL ${label} · ${result.error ?? "unknown"} (${failed} failed)`);
    await sleep(8000);
    continue;
  }

  const slim = buildSlim(pair.season, result.payload);
  db.exec("begin");
  try {
    upsertSeason.run(pair.leagueId, pair.season, slim, Date.now());
    setMeta(metaKey, "1");
    db.exec("commit");
  } catch (err) {
    db.exec("rollback");
    failed++;
    setMeta(`seedhs:err:${pair.leagueId}:${pair.season}`, String(err).slice(0, 200));
    console.log(`ERROR ${label}: ${String(err).slice(0, 160)}`);
    await sleep(2000);
    continue;
  }

  saved++;
  rawBytes += result.rawBytes;
  slimBytes += slim.length;
  const elapsed = Math.round((Date.now() - started) / 1000);
  console.log(
    `[${i + 1}/${pairs.length}] ${label} · raw ${Math.round(result.rawBytes / 1024)} KB → ` +
      `slim ${Math.round(slim.length / 1024)} KB · saved=${saved} skipped=${skipped} ` +
      `failed=${failed} ${elapsed}s`,
  );
  await sleep(1000);
}

const count = db.prepare("select count(*) c from league_seasons").get().c;
const payloadBytes = db
  .prepare("select coalesce(sum(length(payload)), 0) b from league_seasons")
  .get().b;
console.log(
  JSON.stringify({
    db: dbPath,
    leagues: leagues.length,
    maxSeasons,
    pairs: pairs.length,
    saved,
    skipped,
    failed,
    leagueSeasons: count,
    payloadBytes,
    rawBytes,
    slimBytes,
    elapsedSec: Math.round((Date.now() - started) / 1000),
  }),
);
