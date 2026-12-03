// 抓取全站赛事/球队英文名（供中文词典扩充）。走服务器上的 /api/fm 代理，
// 结果写入 .data/name-crawl.json，可重复运行（已抓过的联赛跳过）。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";

const BASE = process.env.CRAWL_BASE || "https://kantai.bwin369.fun";
const OUT = ".data/name-crawl.json";
const CONC = Number(process.env.CRAWL_CONC || 1);
const DELAY = Number(process.env.CRAWL_DELAY || 900);
const LIMIT = Number(process.env.CRAWL_LIMIT || 0);

mkdirSync(".data", { recursive: true });
const state = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { leagues: {}, teams: {}, done: [] };
const done = new Set(state.done);

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      return await r.json();
    } catch (e) {
      if (i === tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 4000 * (i + 1)));
    }
  }
}

function harvest(data) {
  const out = { teams: new Set(), leagues: new Set() };
  const t = data?.table;
  if (Array.isArray(t)) {
    for (const g of t) {
      const d = g?.data;
      if (!d) continue;
      if (d.leagueName) out.leagues.add(d.leagueName);
      for (const row of d.table?.all ?? []) if (row?.name) out.teams.add(row.name);
    }
  }
  for (const key of ["allMatches", "matches"]) {
    const a = data?.fixtures?.[key];
    const b = data?.overview?.[key];
    const list = Array.isArray(a) ? a : Array.isArray(b) ? b : [];
    for (const m of list) {
      for (const s of ["home", "away"]) {
        const n = m?.[s]?.name;
        if (n) out.teams.add(n);
      }
    }
  }
  const ovm = data?.overview?.leagueOverviewMatches;
  for (const m of Array.isArray(ovm) ? ovm : []) {
    for (const s of ["home", "away"]) {
      const n = m?.[s]?.name;
      if (n) out.teams.add(n);
    }
  }
  const dn = data?.details?.name;
  if (dn) out.leagues.add(dn);
  return out;
}

const all = await getJson(`${BASE}/api/fm/data/allLeagues`);
const ids = [];
for (const c of all.countries ?? []) for (const l of c.leagues ?? []) if (l.id) ids.push(l.id);
const todo = ids.filter((id) => !done.has(String(id)));
console.log(`leagues total=${ids.length} pending=${todo.length}`);
const work = LIMIT ? todo.slice(0, LIMIT) : todo;
let idx = 0, ok = 0, fail = 0;

async function worker() {
  while (idx < work.length) {
    const id = work[idx++];
    try {
      await new Promise((res) => setTimeout(res, DELAY + Math.random() * 800));
      const data = await getJson(`${BASE}/api/fm/data/leagues?id=${id}`);
      const h = harvest(data);
      for (const n of h.teams) state.teams[n] = state.teams[n] || 1;
      for (const n of h.leagues) state.leagues[n] = state.leagues[n] || 1;
      done.add(String(id));
      ok++;
    } catch (e) {
      fail++;
      console.log("FAIL", id, String(e?.message || e));
    }
    if ((ok + fail) % 20 === 0) {
      state.done = [...done];
      writeFileSync(OUT, JSON.stringify(state, null, 1));
      console.log(`progress ${ok + fail}/${work.length} ok=${ok} fail=${fail} teams=${Object.keys(state.teams).length} leagues=${Object.keys(state.leagues).length}`);
    }
  }
}
await Promise.all(Array.from({ length: CONC }, worker));
state.done = [...done];
writeFileSync(OUT, JSON.stringify(state, null, 1));
console.log(`DONE ok=${ok} fail=${fail} teams=${Object.keys(state.teams).length} leagues=${Object.keys(state.leagues).length}`);
