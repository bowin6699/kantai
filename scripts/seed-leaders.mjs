#!/usr/bin/env node
/**
 * 联赛榜单回填（league_leaders / league_season_index）——本机或服务器跑，1 req/s 串行。
 *
 * 干什么：对 `leagues` 表里「有赛程的联赛」（按 matches 数量降序，默认前 60 个）各抓
 *  1) `data/leagues?id=…`：抽赛季索引（可选赛季 / 赛季 id / 历届冠亚军），写
 *     `league_season_index(league_id, seasons, updated_at)`；
 *  2) `data.fotmob.com/stats/{leagueId}/season/{seasonId}/topstats.json`：每季一份
 *     76 张数据榜（上游每榜只给 Top 3），瘦身后写
 *     `league_leaders(league_id, season, season_id, payload, updated_at)`。
 *
 * 为什么只存入口榜单：上游 topstats 一季约 10–11 KB，76 张榜但每张只有 Top 3；
 * 完整榜需要按 fetchAllUrl 逐榜再抓（一季 76 个请求），本脚本按任务约定只抓 topstats。
 * 站在联赛页「上游挂掉时还能看到球员榜 / 赛季选择器」的兜底角度，Top 3 已经够用。
 *
 * 断点续跑：已入库且是瘦身格式的 (league, season) 直接跳过；成功后写 meta
 * `seedld:{id}:{season}`；永久失败写 meta `seedld:err:{id}:{season}`，联赛索引永久失败写
 * `seedld:idxerr:{id}`。重跑时这些都会被跳过，不会反复撞墙。
 *
 * 用法：
 *   node scripts/seed-leaders.mjs                                   # 默认前 60 联赛 × 2 赛季（小样本）
 *   node scripts/seed-leaders.mjs --onlyTop=60 --maxSeasons=20      # 正式回填（约 1200 个赛季）
 *   node scripts/seed-leaders.mjs --leagues=3 --maxSeasons=20       # 老写法，等价 --onlyTop=3
 *   node scripts/seed-leaders.mjs --leagueIds=47,55 --maxSeasons=3  # 指定联赛（验证用）
 *   node scripts/seed-leaders.mjs --db=/tmp/onefootball.db          # 指定库
 *   node scripts/seed-leaders.mjs --refresh=1                       # 重抓已入库的赛季
 *   node scripts/seed-leaders.mjs --onlyTop=60 --maxSeasons=20 --gap=2000  # 与其它回填并行时放慢到 0.5 req/s
 *
 * 限速：每次请求后 sleep `--gap` 毫秒（默认 1000）；403/429 退避 15s × 重试次数（最多 3 次）；
 * 仍被限流则本次运行提前结束（输出 aborted=true），过几分钟重跑即可从断点继续。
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
const DATA_ORIGIN = "https://data.fotmob.com";
const FM_ORIGIN = "https://www.fotmob.com";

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
/**
 * 请求间隔（毫秒）。默认 1000；服务器上若同时有别的回填在跑，用 `--gap=2000`
 * 把总速率压到双方的合计 ≤1 req/s，避免触发 data.fotmob.com 的 403 限流。
 */
const gapMs = Math.max(0, positiveInt(args.get("gap"), 1000));
const refresh = args.get("refresh") === "1";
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
CREATE TABLE IF NOT EXISTS league_season_index (
  league_id  TEXT    PRIMARY KEY,
  seasons    TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
)`);
db.exec(`
CREATE TABLE IF NOT EXISTS league_leaders (
  league_id  TEXT    NOT NULL,
  season     TEXT    NOT NULL,
  season_id  INTEGER,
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
const getIndex = db.prepare(
  "select seasons from league_season_index where league_id = ?",
);
const upsertIndex = db.prepare(`
  insert into league_season_index(league_id,seasons,updated_at) values(?,?,?)
  on conflict(league_id) do update set
    seasons    = excluded.seasons,
    updated_at = excluded.updated_at
`);
const getLeaders = db.prepare(
  "select payload from league_leaders where league_id = ? and season = ?",
);
const upsertLeaders = db.prepare(`
  insert into league_leaders(league_id,season,season_id,payload,updated_at) values(?,?,?,?,?)
  on conflict(league_id,season) do update set
    season_id  = excluded.season_id,
    payload    = excluded.payload,
    updated_at = excluded.updated_at
`);

/* ------------------------------ 上游抓取 ------------------------------ */

/** 抓一个 JSON 资源；429 退避 15s 重试，403（S3 对象不存在）直接判定为永久失败，共 3 次。 */
async function getJson(url, validate, tries = 3) {
  let lastError = "unknown";
  let retryable = false;

  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          Accept: "application/json, text/plain, */*",
          Referer: `${FM_ORIGIN}/`,
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) {
        const text = await res.text();
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch {
          lastError = "unexpected payload (invalid JSON)";
          retryable = true;
          await sleep(1500 * (i + 1));
          continue;
        }
        if (!validate(parsed)) {
          lastError = "unexpected payload";
          retryable = true;
          await sleep(1500 * (i + 1));
          continue;
        }
        return { payload: parsed, rawBytes: text.length };
      }
      lastError = `HTTP ${res.status}`;
      // data.fotmob.com 是 S3/CloudFront：对象不存在时返回 403 + AccessDenied（实测个别
      // 老赛季的 topstats 就是缺的），这不是限流，直接按永久失败跳过，不要 abort 整轮；
      // 429 才是限流，退避后重试。
      if (res.status === 403) {
        return { error: lastError, retryable: false };
      }
      retryable = res.status === 429;
      await sleep(
        retryable ? 15000 * (i + 1) : 1500 * (i + 1),
      );
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      retryable = true;
      await sleep(2000 * (i + 1));
    }
  }
  return { error: lastError, retryable };
}

/* ------------------------------ 瘦身 ------------------------------ */

const isRecord = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

const isLeaguePayload = (parsed) => isRecord(parsed) && isRecord(parsed.details);
const isTopStatsPayload = (parsed) =>
  isRecord(parsed) && Array.isArray(parsed.TopLists);

/** 上游 `data/leagues` 响应 → 赛季索引瘦身对象（与 lib/db.ts 的格式一致）。 */
function buildSeasonIndex(payload) {
  const available = [];
  if (Array.isArray(payload.allAvailableSeasons)) {
    for (const value of payload.allAvailableSeasons) {
      const season = text(value);
      if (season) available.push(season);
    }
  }

  const links = [];
  const seen = new Set();
  const statLinks = isRecord(payload.stats) ? payload.stats.seasonStatLinks : null;
  if (Array.isArray(statLinks)) {
    for (const value of statLinks) {
      if (!isRecord(value)) continue;
      const name = text(value.Name) ?? text(value.name);
      if (!name || seen.has(name)) continue;
      const seasonId = num(value.TournamentId) ?? num(value.tournamentId) ?? 0;
      seen.add(name);
      links.push({ name, seasonId });
    }
  }

  const winners = [];
  if (Array.isArray(payload.seasons)) {
    for (const value of payload.seasons) {
      if (!isRecord(value)) continue;
      const seasonName = text(value.seasonName);
      if (!seasonName) continue;
      const clean = (node) => {
        if (!isRecord(node)) return null;
        const id = num(node.id);
        const name = text(node.name);
        return id === null || name === null ? null : { id, name };
      };
      winners.push({
        seasonName,
        winner: clean(value.winner),
        loser: clean(value.loser),
      });
    }
  }

  if (!available.length && !links.length && !winners.length) return null;
  return {
    available: available.length ? available : links.map((l) => l.name),
    links,
    winners,
  };
}

/** 上游 topstats 响应 → 瘦身 payload（与 lib/db.ts 的格式一致）。 */
function buildLeadersPayload(payload, fallbackLeagueName) {
  const lists = [];
  const seen = new Set();

  const append = (rawLists) => {
    if (!Array.isArray(rawLists)) return;
    for (const value of rawLists) {
      if (!isRecord(value)) continue;
      const stat = text(value.StatName) ?? text(value.stat);
      if (!stat || seen.has(stat)) continue;
      const rawRows = Array.isArray(value.StatList) ? value.StatList : [];
      const rows = [];
      for (const row of rawRows.slice(0, 30)) {
        if (!isRecord(row)) continue;
        const name = text(row.ParticipantName) ?? text(row.name);
        if (!name) continue;
        rows.push({
          name,
          id:
            num(row.ParticiantId) ??
            num(row.ParticipantId) ??
            0,
          teamId: num(row.TeamId) ?? 0,
          teamName: text(row.TeamName) ?? "",
          value: num(row.StatValue) ?? 0,
          sub: num(row.SubStatValue),
          rank: num(row.Rank) ?? rows.length + 1,
          ccode: text(row.ParticipantCountryCode),
          minutes: num(row.MinutesPlayed),
          matches: num(row.MatchesPlayed),
        });
      }
      if (!rows.length) continue;
      seen.add(stat);
      lists.push({
        stat,
        title: text(value.Title) ?? text(value.LocalizedTitle) ?? stat,
        localizedTitleId: text(value.LocalizedTitleId),
        rows,
      });
    }
  };

  append(payload.TopLists);
  append(payload.ExtraTopLists);
  if (!lists.length) return null;
  return {
    leagueName: text(payload.LeagueName) ?? fallbackLeagueName,
    lists,
  };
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

const totalUpperBound = leagues.length * maxSeasons;
console.log(
  `db=${dbPath} leagues=${leagues.length} maxSeasons=${maxSeasons} ` +
    `maxPairs=${totalUpperBound} refresh=${refresh ? 1 : 0}`,
);

/* ------------------------------ 主循环 ------------------------------ */

const started = Date.now();
let saved = 0;
let skipped = 0;
let failed = 0;
let indexSaved = 0;
let indexReused = 0;
let rawBytes = 0;
let slimBytes = 0;
let aborted = false;

/** 读库里的赛季索引（格式不对就当没有）。 */
function storedIndex(leagueId) {
  const raw = getIndex.get(String(leagueId))?.seasons;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.links)) return null;
    const links = parsed.links
      .filter((l) => isRecord(l) && text(l.name))
      .map((l) => ({ name: text(l.name), seasonId: num(l.seasonId) ?? 0 }));
    const available = Array.isArray(parsed.available)
      ? parsed.available.map(text).filter(Boolean)
      : [];
    const winners = Array.isArray(parsed.winners) ? parsed.winners : [];
    return { available, links, winners };
  } catch {
    return null;
  }
}

outer: for (const league of leagues) {
  // 1) 赛季索引：库里有就复用，没有就抓 data/leagues（同时写索引）。
  let index = storedIndex(league.id);
  if (index && index.links.length) {
    indexReused++;
  } else if (getMeta(`seedld:idxerr:${league.id}`) !== null) {
    skipped++;
    continue;
  } else {
    const result = await getJson(
      `${FM_ORIGIN}/api/data/leagues?id=${league.id}`,
      isLeaguePayload,
    );
    if (!result.payload) {
      failed++;
      setMeta(`seedld:idxerr:${league.id}`, result.error ?? "unknown");
      console.log(`FAIL index ${league.id} ${league.name} · ${result.error ?? "unknown"}`);
      if (result.retryable) {
        aborted = true;
        break;
      }
      await sleep(8000);
      continue;
    }
    index = buildSeasonIndex(result.payload);
    if (!index) {
      failed++;
      setMeta(`seedld:idxerr:${league.id}`, "unexpected payload (season index)");
      console.log(`FAIL index ${league.id} ${league.name} · unexpected payload`);
      await sleep(2000);
      continue;
    }
    db.exec("begin");
    try {
      upsertIndex.run(String(league.id), JSON.stringify(index), Date.now());
      setMeta(`seedld:index:${league.id}`, "1");
      db.exec("commit");
    } catch (err) {
      db.exec("rollback");
      failed++;
      console.log(`ERROR index ${league.id}: ${String(err).slice(0, 160)}`);
      continue;
    }
    indexSaved++;
    rawBytes += result.rawBytes;
    slimBytes += JSON.stringify(index).length;
    console.log(
      `index ${league.id} ${league.name} · seasons=${index.available.length} ` +
        `links=${index.links.length} winners=${index.winners.length}`,
    );
    await sleep(gapMs);
  }

  // 2) 逐赛季抓榜单（最多 maxSeasons 个；联赛赛季数不够就少抓）。
  const count = Math.min(maxSeasons, index.links.length);
  for (let slot = 0; slot < count; slot++) {
    const link = index.links[slot];
    if (!link.seasonId) continue;
    const metaKey = `seedld:${league.id}:${link.name}`;

    if (!refresh && getLeaders.get(String(league.id), link.name)) {
      if (getMeta(metaKey) === null) setMeta(metaKey, "1");
      skipped++;
      continue;
    }

    // 上次已判定为永久失败的赛季（如上游对该赛季 topstats 返回 403/404）直接跳过，
    // 避免续跑时在同一处反复 abort；确需重试时加 --refresh=1。
    if (!refresh && getMeta(`seedld:err:${league.id}:${link.name}`) !== null) {
      skipped++;
      continue;
    }

    const url = `${DATA_ORIGIN}/stats/${league.id}/season/${link.seasonId}/topstats.json`;
    const result = await getJson(url, isTopStatsPayload);
    if (!result.payload) {
      failed++;
      setMeta(`seedld:err:${league.id}:${link.name}`, result.error ?? "unknown");
      console.log(
        `FAIL ${league.id} ${league.name} ${link.name} · ${result.error ?? "unknown"}`,
      );
      if (result.retryable) {
        aborted = true;
        break outer;
      }
      await sleep(gapMs);
      continue;
    }

    const built = buildLeadersPayload(result.payload, league.name);
    if (!built) {
      failed++;
      setMeta(`seedld:err:${league.id}:${link.name}`, "unexpected payload (no lists)");
      console.log(`FAIL ${league.id} ${league.name} ${link.name} · no lists`);
      await sleep(2000);
      continue;
    }

    const slim = JSON.stringify(built);
    db.exec("begin");
    try {
      upsertLeaders.run(
        String(league.id),
        link.name,
        link.seasonId,
        slim,
        Date.now(),
      );
      setMeta(metaKey, "1");
      db.exec("commit");
    } catch (err) {
      db.exec("rollback");
      failed++;
      setMeta(`seedld:err:${league.id}:${link.name}`, String(err).slice(0, 200));
      console.log(`ERROR ${league.id} ${link.name}: ${String(err).slice(0, 160)}`);
      await sleep(2000);
      continue;
    }

    saved++;
    rawBytes += result.rawBytes;
    slimBytes += slim.length;
    const elapsed = Math.round((Date.now() - started) / 1000);
    console.log(
      `[${saved + skipped}/${totalUpperBound}] ${league.id} ${league.name} ${link.name} · ` +
        `raw ${Math.round(result.rawBytes / 1024)} KB → slim ${Math.round(slim.length / 1024)} KB · ` +
        `lists=${built.lists.length} saved=${saved} skipped=${skipped} failed=${failed} ${elapsed}s`,
    );
    await sleep(gapMs);
  }
}

/* ------------------------------ 汇总 ------------------------------ */

const indexCount = db
  .prepare("select count(*) c from league_season_index")
  .get().c;
const leadersCount = db
  .prepare("select count(*) c from league_leaders")
  .get().c;
const payloadBytes = db
  .prepare("select coalesce(sum(length(payload)), 0) b from league_leaders")
  .get().b;

console.log(
  JSON.stringify({
    db: dbPath,
    leagues: leagues.length,
    maxSeasons,
    saved,
    skipped,
    failed,
    indexSaved,
    indexReused,
    leagueIndex: indexCount,
    leagueLeaders: leadersCount,
    payloadBytes,
    rawBytes,
    slimBytes,
    aborted,
    elapsedSec: Math.round((Date.now() - started) / 1000),
  }),
);
