#!/usr/bin/env node
/**
 * Round 43：集锦负缓存主动轮询「集成测试」（真实 SQLite + 真实 `lib/db.ts` +
 * 真实 `lib/sources/hoofoot.ts`，只把 hoofoot 列表页的外网请求换成本地 fixture HTML）。
 *
 * 与 `scripts/test-highlight-poll.mjs`（纯函数单测）互补，覆盖单测无法证明的链路：
 *   ① 查到视频即停：一次轮询内 A/B 两场匹配成功 → `matched:true` 落库，下一次轮询
 *      不再产生外网请求、不再重查（`polled=0`）；
 *   ② 复用同一查询/缓存路径：3 个候选只用 1 次列表请求（列表缓存被复用），
 *      结果统一经 `writeCachedResult` 写 `match_highlights`；
 *   ③ 24h 窗口：近似结束（开球+2h）超过 24h 的负缓存不再进入主动轮询，负缓存
 *      TTL 回落到 6h（`negativeTtlMs`）；
 *   ④ 服务器重启恢复：父进程 close 后，**新进程**从 DB 派生候选继续轮询
 *      （C 场视频迟到 → 新进程里查到并落库；D 仍无视频 → 负缓存刷新 `fetched_at`），
 *      无内存队列、不丢不重；
 *   ⑤ 失败路径：列表请求抛错 → 不写缓存、`fetched_at` 不变、函数不抛错（下一轮重试）。
 *
 * 运行：`node --experimental-strip-types scripts/test-highlight-poll-e2e.mjs`
 * 退出码：0 全过 / 1 有失败。
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerHooks } from "node:module";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIN = 60_000;
const HOUR = 60 * MIN;

/* ------------------------------ 加载源码 ------------------------------ */

function withTsExtension(specifier) {
  if (!specifier.startsWith(".")) return null;
  if (/\.[cm]?[jt]sx?$/.test(specifier)) return null;
  return `${specifier}.ts`;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const withTs = withTsExtension(specifier);
      if (!withTs) throw error;
      return nextResolve(withTs, context);
    }
  },
});

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "hl-poll-e2e-"));
const DB_FILE = path.join(TMP, "e2e.db");
const SCHEMA_FILE = path.join(ROOT, "db", "schema.sql");
process.env.ONEFOOTBALL_DB = DB_FILE;
process.env.ONEFOOTBALL_SCHEMA = SCHEMA_FILE;

const db = await import("../lib/db.ts");
const hoofoot = await import("../lib/sources/hoofoot.ts");

/* ---------------------------- fixture 列表页 ---------------------------- */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** hoofoot 卡片 HTML（标题日期用比赛 UTC 开球日，落在 ±1 天容错内）。 */
function card(home, away, kickoffIso, league = "Premier League") {
  const date = new Date(kickoffIso);
  const title = `${home} vs ${away} Highlights - ${MONTHS[date.getUTCMonth()]} ${String(
    date.getUTCDate(),
  ).padStart(2, "0")}, ${date.getUTCFullYear()}`;
  return `<!doctype html><html><body>
<div class="pagination-item">
  <a href="/full-matches/${league.toLowerCase().replace(/[^a-z0-9]+/g, "-")}/${home
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")}-vs-${away
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")}-highlights-2-1">
    <h3>${title}</h3>
    <span class="uppercase">${league}</span>
    <span class="cta">Highlights</span>
  </a>
</div>
</body></html>`;
}

const NEGATIVE = JSON.stringify({ matched: false, source: "hoofoot" });

/* --------------------------- 断言 / 工具框架 --------------------------- */

let pass = 0;
let assertCount = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
  } catch (error) {
    failures.push({ name, error });
    console.log(`FAIL  ${name}  →  ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  pass += 1;
  console.log(`PASS  ${name}`);
}

function eq(actual, expected, message) {
  assertCount += 1;
  assert.deepEqual(actual, expected, message);
}

function isMatched(row) {
  return row != null && JSON.parse(row.payload).matched === true;
}

const iso = (ms) => new Date(ms).toISOString();
const NOW = Date.now();

/* ------------------------------- 造数据 ------------------------------- */

db.initDb();
db.upsertLeague({ id: 47, name: "Premier League" });
db.upsertTeam({ id: 10261, name: "Newcastle United", league_id: 47 });
db.upsertTeam({ id: 10260, name: "Manchester United", league_id: 47 });
db.upsertTeam({ id: 9825, name: "Arsenal", league_id: 47 });
db.upsertTeam({ id: 8455, name: "Chelsea", league_id: 47 });
db.upsertTeam({ id: 111, name: "St. Louis City", league_id: 47 });
db.upsertTeam({ id: 112, name: "Los Angeles FC", league_id: 47 });
db.upsertTeam({ id: 113, name: "Portland Timbers", league_id: 47 });
db.upsertTeam({ id: 114, name: "Seattle Sounders", league_id: 47 });
db.upsertTeam({ id: 115, name: "Chicago Fire", league_id: 47 });
db.upsertTeam({ id: 116, name: "Columbus Crew", league_id: 47 });
db.upsertTeam({ id: 117, name: "Toronto FC", league_id: 47 });
db.upsertTeam({ id: 118, name: "Montreal Impact", league_id: 47 });

/** 已完赛、开球时间在 now 之前 3h / 4h / 6h 等。 */
function seedMatch(id, kickoffAgoMs, homeId, awayId, status = "FT") {
  db.upsertMatch({
    id,
    league_id: 47,
    utc_time: iso(NOW - kickoffAgoMs),
    home_id: homeId,
    away_id: awayId,
    home_score: 2,
    away_score: 1,
    status,
  });
}

function seedNegative(id, fetchedAgoMs = 2 * HOUR) {
  db.upsertMatchHighlightRow({
    matchId: String(id),
    payload: NEGATIVE,
    fetchedAt: NOW - fetchedAgoMs,
    updatedAt: NOW - fetchedAgoMs,
  });
}

const A = 5795543; // Newcastle United vs Manchester United（fixture 有卡片）
const B = 5795537; // Arsenal vs Chelsea（fixture 有卡片）
const C = 6561765; // St. Louis City vs Los Angeles FC（父进程无卡片，迟到视频）
const D = 7000001; // 一直无卡片（重启后仍负缓存）
const E = 7000002; // 27h 前开球（超出 24h 窗口）
const F = 7000003; // 失败路径候选（列表请求抛错）

seedMatch(A, 3 * HOUR, 10261, 10260);
seedMatch(B, 4 * HOUR, 9825, 8455);
seedMatch(C, 6 * HOUR, 111, 112);
seedNegative(A);
seedNegative(B);
seedNegative(C);

/* ------------------------- 父进程 ①：查到即停 ------------------------- */

let fetchCalls = 0;
let listHtml = card("Newcastle United", "Manchester United", iso(NOW - 3 * HOUR)) +
  card("Arsenal", "Chelsea", iso(NOW - 4 * HOUR));
globalThis.fetch = async () => {
  fetchCalls += 1;
  await new Promise((resolve) => setTimeout(resolve, 5));
  return new Response(listHtml, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
};

const first = await hoofoot.pollPendingHighlights({ budgetMs: 30_000, limit: 40 });
const afterFirst = {
  A: db.getMatchHighlightRow(A),
  B: db.getMatchHighlightRow(B),
  C: db.getMatchHighlightRow(C),
};

check("① 一次轮询把 A/B 两场从负缓存翻成 matched:true", () => {
  eq(first.scanned, 3, "SQL 粗筛应看到 A/B/C 三行");
  eq(first.polled, 3, "三个候选都应被轮询");
  eq(first.matchedNow, 2, "A/B 应匹配成功、C 仍无视频");
  eq(isMatched(afterFirst.A), true, "A 应落库为 matched:true");
  eq(isMatched(afterFirst.B), true, "B 应落库为 matched:true");
});

check("② 三个候选只发一次列表请求（复用同一查询路径）", () => {
  eq(fetchCalls, 1, "列表缓存应被复用，只发 1 次外网请求");
});

const second = await hoofoot.pollPendingHighlights({ budgetMs: 30_000, limit: 40 });
check("① 二次轮询 polled=0 且无新外网请求", () => {
  eq(second.polled, 0, "A/B 已 matched、C 在 1h 间隔内，都不应再轮询");
  eq(second.matchedNow, 0, "不应再有新匹配");
  eq(fetchCalls, 1, "不应产生新外网请求");
});

/* -------------------- 父进程 ②：窗口 / TTL 边界（纯函数） -------------------- */

function pollRow(overrides = {}) {
  return {
    matchId: "1",
    fetchedAt: NOW - 2 * HOUR,
    payload: NEGATIVE,
    utcTime: iso(NOW - 5 * HOUR),
    status: "FT",
    homeName: "Newcastle United",
    awayName: "Manchester United",
    leagueName: "Premier League",
    ...overrides,
  };
}

check("③ 近似结束后正好 24h 仍入选", () => {
  const kickoff = NOW - 2 * HOUR - 24 * HOUR;
  eq(
    hoofoot.selectHighlightPollCandidates(
      [pollRow({ utcTime: iso(kickoff) })],
      NOW,
    ).length,
    1,
  );
});

check("③ 近似结束后 24h+1ms 不再入选（超窗口）", () => {
  const kickoff = NOW - 2 * HOUR - 24 * HOUR - 1;
  eq(
    hoofoot.selectHighlightPollCandidates(
      [pollRow({ utcTime: iso(kickoff) })],
      NOW,
    ).length,
    0,
  );
});

check("③ 窗口外负缓存 TTL 回落 6h、窗口内 1h", () => {
  const kickoffInside = NOW - 25 * HOUR; // 26h 边界内
  const kickoffOutside = NOW - 26 * HOUR - 1;
  eq(hoofoot.negativeTtlMs(kickoffInside, NOW), 1 * HOUR);
  eq(hoofoot.negativeTtlMs(NOW - 26 * HOUR, NOW), 1 * HOUR, "26h 边界仍是 1h");
  eq(hoofoot.negativeTtlMs(kickoffOutside, NOW), 6 * HOUR);
  eq(hoofoot.negativeTtlMs(null, NOW), 6 * HOUR);
  eq(hoofoot.negativeTtlMs(Number.NaN, NOW), 6 * HOUR);
});

/* ------------- 造 D/E/F：重启继续轮询 / 24h 窗口外 / 失败路径 ------------- */

seedMatch(D, 3 * HOUR, 113, 114);
seedMatch(E, 27 * HOUR, 115, 116);
seedMatch(F, 3 * HOUR, 117, 118);
for (const id of [D, E]) seedNegative(id);

/* -------------------- ③ 重启恢复：把 C 回拨 + 关掉连接 -------------------- */

// C 的负缓存回拨到 2h 前（模拟「1 小时后应重新轮询」），关连接后由子进程从 DB 恢复。
db.getDb()
  .prepare("UPDATE match_highlights SET fetched_at = ? WHERE match_id = ?")
  .run(NOW - 2 * HOUR, String(C));

db.closeDb();

/* ------------------------- 子进程：重启 + 失败 ------------------------- */

const HOOKS = `
function withTsExtension(specifier) {
  if (!specifier.startsWith(".")) return null;
  if (/\\.[cm]?[jt]sx?$/.test(specifier)) return null;
  return specifier + ".ts";
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const withTs = withTsExtension(specifier);
      if (!withTs) throw error;
      return nextResolve(withTs, context);
    }
  },
});
`;

const childFile = path.join(TMP, "child.mjs");

/** 新进程：可选 fixture HTML / 网络故障，跑一次 pollPendingHighlights，打印 JSON。 */
function runChildPoll(name, fixtureMode, html) {
  fs.writeFileSync(
    childFile,
    `import { registerHooks } from "node:module";
${HOOKS}
const ROOT = ${JSON.stringify(ROOT)};
const hoofoot = await import("file://" + ROOT + "/lib/sources/hoofoot.ts");
const mode = ${JSON.stringify(fixtureMode)};
if (mode === "down") {
  const db = await import("file://" + ROOT + "/lib/db.ts");
  db.upsertMatchHighlightRow({
    matchId: "7000003",
    payload: '{"matched":false,"source":"hoofoot"}',
    fetchedAt: Date.now() - 2 * 60 * 60_000,
    updatedAt: Date.now() - 2 * 60 * 60_000,
  });
}
globalThis.fetch = async () => {
  if (mode === "down") throw new Error("simulated hoofoot network down");
  return new Response(${JSON.stringify(html ?? "")}, { status: 200 });
};
const stats = await hoofoot.pollPendingHighlights({ budgetMs: 30_000, limit: 40 });
console.log("POLL_JSON " + JSON.stringify(stats));
`,
  );
  const result = spawnSync(process.execPath, ["--experimental-strip-types", childFile], {
    cwd: ROOT,
    env: {
      ...process.env,
      ONEFOOTBALL_DB: DB_FILE,
      ONEFOOTBALL_SCHEMA: SCHEMA_FILE,
    },
    encoding: "utf8",
    timeout: 120_000,
  });
  if (result.status !== 0) {
    throw new Error(`子进程 ${name} 失败：status=${result.status}\n${result.stderr?.slice(-2000)}`);
  }
  const line = (result.stdout || "")
    .split("\n")
    .find((item) => item.startsWith("POLL_JSON "));
  if (!line) throw new Error(`子进程 ${name} 未输出 POLL_JSON：${result.stdout?.slice(-1000)}`);
  return JSON.parse(line.slice("POLL_JSON ".length));
}

/* ------------------- 子进程一：C 的迟到视频（新进程恢复） ------------------- */

const htmlAfterRestart =
  card("Newcastle United", "Manchester United", iso(NOW - 3 * HOUR)) +
  card("Arsenal", "Chelsea", iso(NOW - 4 * HOUR)) +
  card("St. Louis City", "Los Angeles FC", iso(NOW - 6 * HOUR));

const restartStats = runChildPoll("restart", "ok", htmlAfterRestart);

check("④ 新进程（模拟重启）从 DB 恢复候选并继续轮询", () => {
  eq(restartStats.polled, 2, "重启后应继续轮询 C/D 两个负缓存候选");
  eq(restartStats.matchedNow, 1, "C 的视频已出现，应在重启后的进程里查到");
});

/* ------------------------- 子进程二：网络失败不写缓存 ------------------------- */

const failStats = runChildPoll("fail", "down", "");
check("⑤ 列表请求失败：不写缓存、不抛错", () => {
  eq(failStats.polled, 1, "失败轮询仍应尝试一次候选（F）");
  eq(failStats.matchedNow, 0, "失败时不应产生匹配");
});

/* ----------------------------- 子进程三：dump ----------------------------- */

const dumpFile = path.join(TMP, "dump.mjs");
fs.writeFileSync(
  dumpFile,
  `import { registerHooks } from "node:module";
${HOOKS}
const ROOT = ${JSON.stringify(ROOT)};
const db = await import("file://" + ROOT + "/lib/db.ts");
const hoofoot = await import("file://" + ROOT + "/lib/sources/hoofoot.ts");
const ids = ${JSON.stringify([A, B, C, D, E, F])};
const rows = Object.fromEntries(ids.map((id) => [id, db.getMatchHighlightRow(id)]));
const floor = new Date(Date.now() - 26 * 60 * 60_000).toISOString();
const pollRows = db.listHighlightPollRows(floor, 40);
const candidates = hoofoot.selectHighlightPollCandidates(pollRows, Date.now());
console.log(JSON.stringify({ rows, candidates: candidates.map((row) => row.matchId) }));
`,
);
const dumpResult = spawnSync(process.execPath, ["--experimental-strip-types", dumpFile], {
  cwd: ROOT,
  env: {
    ...process.env,
    ONEFOOTBALL_DB: DB_FILE,
    ONEFOOTBALL_SCHEMA: SCHEMA_FILE,
  },
  encoding: "utf8",
  timeout: 120_000,
});
if (dumpResult.status !== 0) {
  throw new Error(`dump 子进程失败：${dumpResult.stderr?.slice(-2000)}`);
}
const dump = JSON.parse((dumpResult.stdout || "").trim().split("\n").pop());

check("④ 重启后：C 已 matched:true，D 负缓存被刷新，F 未被失败轮询改写", () => {
  eq(isMatched(dump.rows[C]), true, "C 应在新进程里翻成 matched:true");
  eq(isMatched(dump.rows[A]), true);
  eq(isMatched(dump.rows[B]), true);
  eq(JSON.parse(dump.rows[D].payload).matched, false, "D 仍应是负缓存");
  eq(dump.rows[D].fetchedAt >= NOW, true, "D 的 fetched_at 应被重启后的轮询刷新");
  eq(Math.abs(dump.rows[F].fetchedAt - (NOW - 2 * HOUR)) < 60_000, true, "F 的 fetched_at 不应被失败轮询改动");
  eq(dump.rows[E].fetchedAt, NOW - 2 * HOUR, "E 不应被轮询（超出 24h 窗口）");
});

check("⑤ 重启后只剩失败轮询的 F 仍是候选（A/B/C 已匹配，D 在 1h 间隔内，E 超出窗口）", () => {
  eq(dump.candidates, [String(F)], "失败轮询不写缓存，下一轮应继续重试 F");
});

/* --------------------------------- 收尾 --------------------------------- */

fs.rmSync(TMP, { recursive: true, force: true });

console.log(`\nSUMMARY pass=${pass} fail=${failures.length} total=${pass + failures.length} asserts=${assertCount}`);
if (assertCount < 20) {
  console.error(`断言数 ${assertCount} < 20，疑似覆盖缩水，判失败`);
  process.exit(1);
}
if (failures.length > 0) process.exit(1);
