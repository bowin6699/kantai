#!/usr/bin/env node
/**
 * 球员中文名词典统计。
 *
 * 读取：
 *   .data/players-top5.json      抓取到的五大联赛球员（{id,name,team}）
 *   .data/by-league-<id>.txt     按联赛/球队分组的名单（用于 team → league 映射）
 *   lib/zh/league-<id>.ts        各联赛词典
 *
 * 输出：总条目、总球员、整体覆盖率、按联赛覆盖率、未命中球员示例、可疑 key。
 *
 * 用法：node scripts/zh-dict-stats.mjs [--list-missing]
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LEAGUES = [
  { id: 47, name: "英超" },
  { id: 87, name: "西甲" },
  { id: 54, name: "德甲" },
  { id: 55, name: "意甲" },
  { id: 53, name: "法甲" },
];

const listMissing = process.argv.includes("--list-missing");

function readDict(leagueId) {
  const file = path.join(root, `lib/zh/league-${leagueId}.ts`);
  if (!existsSync(file)) return new Map();
  const src = readFileSync(file, "utf8");
  const dict = new Map();
  // 匹配 `"Name": "译名",` 或 `Name: "译名",`（无引号的合法标识符 key）
  const re = /^\s*("(?:[^"\\]|\\.)*"|[A-Za-z_$][\w$]*)\s*:\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$/;
  for (const line of src.split("\n")) {
    const m = line.match(re);
    if (!m) continue;
    const key = m[1].startsWith('"') ? JSON.parse(m[1]) : m[1];
    dict.set(key, m[2]);
  }
  return dict;
}

function readTeamToLeague() {
  /** @type {Map<string, number>} */
  const map = new Map();
  for (const { id } of LEAGUES) {
    const file = path.join(root, `.data/by-league-${id}.txt`);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^##\s+(.+?)\s+\(\d+\)\s*$/);
      if (m) map.set(m[1], id);
    }
  }
  return map;
}

const players = JSON.parse(
  readFileSync(path.join(root, ".data/players-top5.json"), "utf8"),
);
const teamToLeague = readTeamToLeague();

const dicts = new Map(LEAGUES.map((l) => [l.id, readDict(l.id)]));

// key 跨联赛重复检查：同名球员分处两联赛时译名必须一致，不一致才算冲突
const seen = new Map();
const conflicts = [];
const shared = [];
for (const { id } of LEAGUES) {
  for (const [key, value] of dicts.get(id)) {
    const prev = seen.get(key);
    if (!prev) {
      seen.set(key, { league: id, value });
    } else if (prev.value === value) {
      shared.push(`${key}（${prev.league} / ${id}）`);
    } else {
      conflicts.push(`${key}：${prev.league}=${prev.value} / ${id}=${value}`);
    }
  }
}

const known = new Map();
for (const { id } of LEAGUES) {
  for (const [k, v] of dicts.get(id)) if (!known.has(k)) known.set(k, v);
}

const totalEntries = [...dicts.values()].reduce((n, d) => n + d.size, 0);
const allKeys = new Set(players.map((p) => p.name));
const unknownKeys = [...known.keys()].filter((k) => !allKeys.has(k));

const perLeague = new Map(LEAGUES.map((l) => [l.id, { total: 0, hit: 0, missing: [] }]));
let hit = 0;
for (const p of players) {
  const leagueId = teamToLeague.get(p.team);
  const bucket = perLeague.get(leagueId);
  if (bucket) bucket.total += 1;
  if (known.has(p.name)) {
    hit += 1;
    if (bucket) bucket.hit += 1;
  } else if (bucket && bucket.missing.length < 8) {
    bucket.missing.push(`${p.name} (${p.team})`);
  }
}

const pct = (a, b) => (b === 0 ? "0.0" : ((a / b) * 100).toFixed(1));
const pad = (s, n) => String(s).padEnd(n, " ");

console.log("球员中文名词典统计（五大联赛，2026/27 名单）");
console.log("─".repeat(62));
console.log(`总球员（去重）: ${players.length}`);
console.log(`词典条目:       ${totalEntries}（唯一 key ${known.size}）`);
console.log(
  `命中:           ${hit} / ${players.length} = ${pct(hit, players.length)}%`,
);
console.log("");
console.log(`${pad("联赛", 10)}${pad("球员数", 10)}${pad("收录", 8)}${pad("覆盖率", 10)}`);
for (const l of LEAGUES) {
  const b = perLeague.get(l.id);
  console.log(
    `${pad(`${l.name}(${l.id})`, 10)}${pad(b.total, 10)}${pad(b.hit, 8)}${pad(`${pct(b.hit, b.total)}%`, 10)}`,
  );
}

const unmapped = players.filter((p) => !teamToLeague.has(p.team)).length;
if (unmapped > 0) {
  console.log(`\n⚠ 有 ${unmapped} 名球员的球队无法映射到联赛（按 0 覆盖处理）`);
}
if (unknownKeys.length > 0) {
  console.log(`\n⚠ 词典中有 ${unknownKeys.length} 个 key 在名单里不存在：`);
  for (const k of unknownKeys) console.log(`   - ${JSON.stringify(k)} → ${known.get(k)}`);
}
if (conflicts.length > 0) {
  console.log(`\n⚠ 跨联赛同 key 但译名不一致 ${conflicts.length} 个：`);
  for (const c of conflicts) console.log(`   - ${c}`);
}
if (shared.length > 0) {
  console.log(`\nℹ 跨联赛同 key 且译名一致（正常，如转会/同名音译）${shared.length} 个：${shared.join("，")}`);
}

if (listMissing) {
  console.log("\n各联赛未收录示例（最多 8 个）：");
  for (const l of LEAGUES) {
    const b = perLeague.get(l.id);
    console.log(`  ${l.name}: ${b.missing.join("；") || "—"}`);
  }
}

console.log("\n✓ 统计完成");