#!/usr/bin/env node
/**
 * 本机跑的全站赛程回填（不占用服务器出口 IP）。
 *
 * 为什么在本机跑：阿里云出口 IP 连续抓几十分钟就会被 fotmob 403，
 * 线上未缓存的页面会跟着 502。赛程回填是重活，放本机最安全；
 * 跑完把 `.data/onefootball.db` rsync 回服务器即可。
 *
 * 用法：
 *   node scripts/seed-fixtures-local.mjs            # 默认 .data/onefootball.db
 *   node scripts/seed-fixtures-local.mjs --db=...   # 指定库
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
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(dbPath)) {
  console.error(`db not found: ${dbPath}`);
  process.exit(1);
}
const db = new DatabaseSync(dbPath);

const getMeta = (k) => db.prepare("select value from meta where key = ?").get(k)?.value ?? null;
const setMeta = (k, v) =>
  db.prepare(
    "insert into meta(key,value) values(?,?) on conflict(key) do update set value=excluded.value",
  ).run(k, String(v));

const upsertTeam = db.prepare(`
  insert into teams(id,name,zh_name,league_id,updated_at) values(?,?,?,?,unixepoch())
  on conflict(id) do update set
    updated_at = unixepoch(),
    name = excluded.name,
    zh_name = coalesce(excluded.zh_name, teams.zh_name),
    league_id = coalesce(excluded.league_id, teams.league_id)
`);
const upsertMatch = db.prepare(`
  insert into matches(id,league_id,utc_time,home_id,away_id,home_score,away_score,status,round,updated_at)
  values(?,?,?,?,?,?,?,?,?,unixepoch())
  on conflict(id) do update set
    updated_at = unixepoch(),
    league_id = coalesce(excluded.league_id, matches.league_id),
    utc_time = coalesce(excluded.utc_time, matches.utc_time),
    home_id = coalesce(excluded.home_id, matches.home_id),
    away_id = coalesce(excluded.away_id, matches.away_id),
    home_score = coalesce(excluded.home_score, matches.home_score),
    away_score = coalesce(excluded.away_score, matches.away_score),
    status = coalesce(excluded.status, matches.status),
    round = coalesce(excluded.round, matches.round)
`);

const toId = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const parseScore = (s) => {
  const m = /^(\d+)\s*[-:–]\s*(\d+)$/.exec((s ?? "").trim());
  return m ? [Number(m[1]), Number(m[2])] : [null, null];
};

async function getJson(p, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`https://www.fotmob.com/api/${p}`, {
        headers: { "User-Agent": UA, Referer: "https://www.fotmob.com/" },
        signal: AbortSignal.timeout(25000),
      });
      if (res.ok) return await res.json();
      if (res.status === 403 || res.status === 429) await sleep(15000 * (i + 1));
      else await sleep(2000 * (i + 1));
    } catch {
      await sleep(3000 * (i + 1));
    }
  }
  return null;
}

const all = await getJson("data/allLeagues");
if (!all) {
  console.error("allLeagues failed");
  process.exit(1);
}
const leagues = new Map();
const walk = (v) => {
  if (!v || typeof v !== "object") return;
  if (typeof v.id === "number" && typeof v.name === "string") leagues.set(v.id, v);
  for (const k of ["popular", "leagues", "countries"]) {
    if (Array.isArray(v[k])) v[k].forEach(walk);
  }
};
walk(all);
const list = [...leagues.values()];
console.log(`leagues: ${list.length}, db: ${dbPath}`);

let done = 0;
let newMatches = 0;
for (const lg of list) {
  const key = `seedfx:${lg.id}`;
  if (getMeta(key) === "1") continue;
  const data = await getJson(`data/leagues?id=${lg.id}`);
  if (!data) {
    console.log(`skip (fetch failed): ${lg.id} ${lg.name}`);
    await sleep(8000);
    continue;
  }
  const fx = [
    ...(Array.isArray(data.fixtures?.allMatches) ? data.fixtures.allMatches : []),
    ...(Array.isArray(data.overview?.leagueOverviewMatches) ? data.overview.leagueOverviewMatches : []),
  ];
  const seen = new Set();
  db.exec("begin");
  try {
    for (const f of fx) {
      const id = toId(f?.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const homeId = toId(f.home?.id);
      const awayId = toId(f.away?.id);
      if (homeId && f.home?.name) upsertTeam.run(homeId, f.home.name, null, lg.id);
      if (awayId && f.away?.name) upsertTeam.run(awayId, f.away.name, null, lg.id);
      const [hs, as] = parseScore(f.status?.scoreStr);
      const status = f.status?.cancelled
        ? "cancelled"
        : f.status?.finished
          ? "FT"
          : f.status?.started
            ? "live"
            : "NS";
      upsertMatch.run(id, lg.id, f.status?.utcTime ?? null, homeId, awayId, hs, as, status, f.round != null ? String(f.round) : null);
    }
    setMeta(key, "1");
    db.exec("commit");
  } catch (err) {
    db.exec("rollback");
    console.log(`error league ${lg.id}: ${String(err).slice(0, 120)}`);
    await sleep(2000);
    continue;
  }
  newMatches += seen.size;
  done++;
  if (done % 20 === 0) {
    const c = db.prepare("select count(*) c from matches").get().c;
    console.log(`done ${done}/${list.length} leagues · matches=${c} · +${newMatches}`);
  }
  await sleep(1200);
}

console.log(
  JSON.stringify({
    leagues: db.prepare("select count(*) c from leagues").get().c,
    teams: db.prepare("select count(*) c from teams").get().c,
    players: db.prepare("select count(*) c from players").get().c,
    matches: db.prepare("select count(*) c from matches").get().c,
  }),
);