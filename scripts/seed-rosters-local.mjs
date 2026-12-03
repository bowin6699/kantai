#!/usr/bin/env node
/**
 * 本机补全「球队阵容」（不占服务器出口 IP）。
 *
 * 只处理还没有任何球员的球队：抓 `data/teams?id=` 的 squad 分组 → players。
 * 中文名不写入（渲染时由 zhPlayer 词典/音译决定），所以这里 zh_name 留空。
 *
 * 用法：node scripts/seed-rosters-local.mjs [--db=.data/onefootball.db] [--limit=20]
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
const workers = Math.max(1, Number(args.get("workers") ?? 1));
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

const upsertPlayer = db.prepare(`
  insert into players(id,name,team_id,position,shirt_number,updated_at) values(?,?,?,?,?,unixepoch())
  on conflict(id) do update set
    name = excluded.name,
    team_id = coalesce(excluded.team_id, players.team_id),
    position = coalesce(excluded.position, players.position),
    shirt_number = coalesce(excluded.shirt_number, players.shirt_number),
    updated_at = unixepoch()
`);

const isId = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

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
    `select t.id, t.name from teams t
     where not exists (select 1 from players p where p.team_id = t.id)
     order by t.id`,
  )
  .all();
console.log(`teams without squad: ${rows.length}, db: ${dbPath}`);

let cursor = 0;
let done = 0;
let added = 0;

async function worker() {
  while (true) {
    const idx = cursor++;
    if (limit && done >= limit) return;
    const team = rows[idx];
    if (!team) return;
    const key = `seedroster:${team.id}`;
    if (getMeta(key) === "1") continue;
    const data = await getJson(`data/teams?id=${team.id}`);
    if (!data) {
      console.log(`skip (fetch failed): ${team.id} ${team.name}`);
      await sleep(6000);
      continue;
    }
    const groups = Array.isArray(data.squad?.squad) ? data.squad.squad : [];
    db.exec("begin");
    try {
      for (const group of groups) {
        for (const m of Array.isArray(group?.members) ? group.members : []) {
          if (!isId(m?.id) || !str(m?.name)) continue;
          upsertPlayer.run(
            m.id,
            m.name,
            team.id,
            str(m.role?.key),
            typeof m.shirtNumber === "number" ? m.shirtNumber : null,
          );
          added++;
        }
      }
      setMeta(key, "1");
      db.exec("commit");
    } catch (err) {
      db.exec("rollback");
      console.log(`error team ${team.id}: ${String(err).slice(0, 120)}`);
      await sleep(1500);
      continue;
    }
    done++;
    if (done % 25 === 0) {
      console.log(`teams ${done} · players +${added}`);
    }
    await sleep(600);
  }
}

await Promise.all(Array.from({ length: workers }, () => worker()));

console.log(
  JSON.stringify({
    teams: db.prepare("select count(*) c from teams").get().c,
    players: db.prepare("select count(*) c from players").get().c,
  }),
);