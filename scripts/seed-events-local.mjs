#!/usr/bin/env node
/**
 * 本机补全「已完赛比赛的事件」（不占服务器出口 IP）。
 *
 * 抓 `data/matchDetails?matchId=` 后按 lib/matchIngest.ts 的规则归一到
 * `match_events`：Goal / YellowCard / RedCard / YellowRedCard / Substitution，
 * 其它结构事件忽略；主客队按 `isHome` 落到 team_id。
 *
 * 用法：node scripts/seed-events-local.mjs [--db=...] [--limit=50] [--workers=2]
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
const limit = Number(args.get("limit") ?? 0);
const workers = Math.max(1, Number(args.get("workers") ?? 2));
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(dbPath)) {
  console.error(`db not found: ${dbPath}`);
  process.exit(1);
}
const db = new DatabaseSync(dbPath);
// 多 worker 时避免 SQLITE_BUSY 直接抛错
db.exec("PRAGMA busy_timeout = 8000");

const getMeta = (k) => db.prepare("select value from meta where key = ?").get(k)?.value ?? null;
const setMeta = (k, v) =>
  db.prepare("insert into meta(key,value) values(?,?) on conflict(key) do update set value=excluded.value").run(k, String(v));

const insertEvent = db.prepare(`
  insert into match_events(match_id,type,minute,team_id,player_id,detail)
  values(?,?,?,?,?,?)
  on conflict(match_id,minute,type,player_id) do update set
    team_id = coalesce(excluded.team_id, match_events.team_id),
    detail = coalesce(excluded.detail, match_events.detail)
`);

const rec = (v) => (typeof v === "object" && v !== null && !Array.isArray(v) ? v : null);
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const int = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return Number(v);
  return null;
};
const id = (v) => {
  const n = int(v);
  return n !== null && n > 0 ? n : null;
};
const arr = (v) => (Array.isArray(v) ? v : []);
const truthy = (v) => v === true || (typeof v === "string" && !/^(|false|0|null)$/i.test(v.trim()));

function assistNameOf(event) {
  const assist = str(rec(event.assistPlayer)?.name);
  if (assist) return assist;
  const text = str(event.assistStr);
  if (!text) return null;
  return text.replace(/^assist(ed)?\s+by\s+/i, "").trim() || null;
}

function mapEvent(event, matchId, homeId, awayId) {
  const rawType = str(event.type) ?? "";
  const lower = rawType.toLowerCase();
  let type;
  let playerId = null;
  let detail = null;

  if (lower.includes("substitution")) {
    const swap = arr(event.swap);
    const incoming = rec(swap[0]);
    const outgoing = rec(swap[1]);
    type = "Substitution";
    playerId = id(incoming?.id);
    const inName = str(incoming?.name);
    const outName = str(outgoing?.name);
    detail = outName ? `out: ${outName}` : inName ? `in: ${inName}` : null;
  } else if (lower.includes("card")) {
    const cardLower = (str(event.card) ?? rawType).toLowerCase();
    if (cardLower.includes("yellow") && cardLower.includes("red")) type = "YellowRedCard";
    else if (cardLower.includes("red")) type = "RedCard";
    else type = "YellowCard";
    playerId = id(event.playerId) ?? id(rec(event.player)?.id);
    detail = str(event.card);
  } else if (lower.includes("goal")) {
    type = "Goal";
    playerId = id(event.playerId) ?? id(rec(event.player)?.id);
    const assist = assistNameOf(event);
    detail = truthy(event.ownGoal)
      ? "own goal"
      : str(event.goalDescription) ?? (assist ? `assist: ${assist}` : null);
  } else {
    return null;
  }

  const minute = int(event.time) ?? int(event.timeStr) ?? 0;
  const isHome = event.isHome === true ? true : event.isHome === false ? false : null;
  const teamId = isHome === true ? homeId : isHome === false ? awayId : null;
  return { matchId, minute, type, teamId, playerId: playerId ?? 0, detail };
}

async function getJson(p, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`https://www.fotmob.com/api/${p}`, {
        headers: { "User-Agent": UA, Referer: "https://www.fotmob.com/" },
        signal: AbortSignal.timeout(30000),
      });
      if (res.ok) return await res.json();
      if (res.status === 403 || res.status === 429) await sleep(20000 * (i + 1));
      else await sleep(2500 * (i + 1));
    } catch {
      await sleep(4000 * (i + 1));
    }
  }
  return null;
}

const rows = db
  .prepare(
    `select m.id from matches m
     where m.status = 'FT'
       and not exists (select 1 from match_events e where e.match_id = m.id)
       and not exists (select 1 from meta where key = 'seedev:' || m.id and value = '1')
     order by m.utc_time desc`,
  )
  .all();
console.log(`finished matches without events: ${rows.length}, db: ${dbPath}, workers=${workers}`);

let cursor = 0;
let done = 0;
let events = 0;

async function worker() {
  while (true) {
    const idx = cursor++;
    if (limit && done >= limit) return;
    const row = rows[idx];
    if (!row) return;
    const data = await getJson(`data/matchDetails?matchId=${row.id}`);
    if (!data) {
      console.log(`skip (fetch failed): ${row.id}`);
      await sleep(6000);
      continue;
    }
    const general = rec(data.general);
    const header = rec(data.header);
    const eventsBlock = rec(rec(rec(data.content)?.matchFacts)?.events);
    const rawEvents = arr(eventsBlock?.events);
    const homeId = id(rec(general?.homeTeam)?.id);
    const awayId = id(rec(general?.awayTeam)?.id);
    const mapped = [];
    const seen = new Set();
    for (const item of rawEvents) {
      const e = rec(item);
      if (!e) continue;
      const m = mapEvent(e, row.id, homeId, awayId);
      if (!m) continue;
      const key = `${m.minute}|${m.type}|${m.playerId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      mapped.push(m);
    }
    db.exec("begin");
    try {
      for (const e of mapped) {
        insertEvent.run(e.matchId, e.type, e.minute, e.teamId, e.playerId, e.detail);
      }
      setMeta(`seedev:${row.id}`, "1");
      db.exec("commit");
    } catch (err) {
      db.exec("rollback");
      console.log(`error match ${row.id}: ${String(err).slice(0, 120)}`);
      await sleep(1000);
      continue;
    }
    events += mapped.length;
    done++;
    if (done % 50 === 0) {
      const c = db.prepare("select count(*) c from match_events").get().c;
      console.log(`matches ${done} · events ${c}`);
    }
    await sleep(700);
  }
}

await Promise.all(Array.from({ length: workers }, () => worker()));
console.log(
  JSON.stringify({
    matches: db.prepare("select count(*) c from matches").get().c,
    events: db.prepare("select count(*) c from match_events").get().c,
  }),
);