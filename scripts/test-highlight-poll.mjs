#!/usr/bin/env node
/**
 * Round 43：`lib/sources/hoofoot.ts` 集锦负缓存主动轮询纯函数单测。
 *
 * 覆盖：
 *   ① 正常候选：已结束 3h、上次查询 2h 前、负缓存 → 入选；<1h 间隔 → 不入选；
 *   ② 查到集锦（matched:true）→ 立即停止轮询，无论缓存年龄 / 窗口都不再入选；
 *   ③ 24h 到期：近似结束后 24h 整仍入选、24h+1min 停轮询；同一时刻
 *      `negativeTtlMs()` 窗口内 1h、窗口后回 6h（主动轮询与被动缓存口径一致）；
 *   ④ 重启恢复：同一批 rows 重复派生结果稳定、保持顺序、不丢不重
 *      （候选完全来自 DB 行，不依赖进程内存队列）；
 *   ⑤ 边界：payload 非法 / 结构不对 / 队名空 / 开球时间解析失败 /
 *      未到近似结束时间 → 不入选；空输入 → 空数组；
 *   ⑥ `negativeTtlMs()`：null→6h、NaN→6h、开球后 1h→1h、26h 边界→1h、
 *      26h+1ms→6h、27h→6h。
 *
 * 运行：node --experimental-strip-types scripts/test-highlight-poll.mjs
 * 退出码：0 全过 / 1 有失败（断言数 < 20 也按失败处理，防止覆盖缩水）
 */

import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// 源码使用 TS 风格的无扩展名相对导入（hoofoot.ts → ../db、../highlights）；
// Node ESM 不做扩展名补全，这里补一个解析兜底（与 test-match-ttl.mjs 同法）。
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

// 动态 import：必须等 registerHooks 生效后再加载 hoofoot.ts（它 import ../db 等无扩展名路径）。
// 这里只加载模块，不打开 SQLite；被测函数是纯函数，不会读写库。
const { negativeTtlMs, selectHighlightPollCandidates } = await import(
  "../lib/sources/hoofoot.ts"
);

/* ------------------------------- 断言框架 ------------------------------- */

let pass = 0;
let assertCount = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failures.push({ name, err });
    console.log(`FAIL  ${name}  →  ${err instanceof Error ? err.message : String(err)}`);
  }
}

function eq(actual, expected, message) {
  assertCount += 1;
  assert.equal(actual, expected, message);
}

/* ------------------------------- 测试数据 ------------------------------- */

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse("2026-12-03T12:00:00.000Z");

const NEGATIVE = JSON.stringify({ matched: false, source: "hoofoot" });
const POSITIVE = JSON.stringify({
  matched: true,
  source: "hoofoot",
  pageUrl: "https://hoofoot.net/full-matches/newcastle-united-vs-manchester-united/",
  title: "Newcastle United vs Manchester United 集锦",
});

/**
 * 默认行（正常候选）：开球 5h 前 → 近似结束（开球+2h）3h 前；
 * `fetched_at` 2h 前；负缓存；主客队名齐全；终态 FT。
 */
function makeRow(overrides = {}) {
  return {
    matchId: "5795543",
    fetchedAt: NOW - 2 * HOUR,
    payload: NEGATIVE,
    utcTime: new Date(NOW - 5 * HOUR).toISOString(),
    status: "FT",
    homeName: "Newcastle United",
    awayName: "Manchester United",
    leagueName: "Premier League",
    ...overrides,
  };
}

const matchIds = (rows) => rows.map((row) => row.matchId);

/* ----------------------- ① 正常候选 / 1h 间隔 ----------------------- */

check("① 已结束 3h、上次查询 2h 前、仍负缓存 → 入选", () => {
  const picked = selectHighlightPollCandidates([makeRow()], NOW);
  eq(picked.length, 1, "应入选 1 场");
  eq(picked[0].matchId, "5795543", "入选的应是该场比赛");
});

check("① 上次查询 30 分钟前（<1h 间隔）→ 本轮不入选", () => {
  eq(
    selectHighlightPollCandidates([makeRow({ fetchedAt: NOW - 30 * MIN })], NOW)
      .length,
    0,
  );
});

check("① 间隔边界：整 1h 入选、1h-1ms 不入选", () => {
  eq(
    selectHighlightPollCandidates([makeRow({ fetchedAt: NOW - HOUR })], NOW)
      .length,
    1,
    "间隔整 1h 应入选（>=）",
  );
  eq(
    selectHighlightPollCandidates([makeRow({ fetchedAt: NOW - HOUR + 1 })], NOW)
      .length,
    0,
    "间隔 1h-1ms 不应入选",
  );
});

/* --------------------- ② 查到集锦立即停止轮询 --------------------- */

check("② matched:true → 立即停止轮询（不再入选）", () => {
  eq(
    selectHighlightPollCandidates([makeRow({ payload: POSITIVE })], NOW).length,
    0,
  );
  // 即使缓存很旧（远超 1h），正缓存也不会被重新轮询。
  eq(
    selectHighlightPollCandidates(
      [makeRow({ payload: POSITIVE, fetchedAt: NOW - 5 * HOUR })],
      NOW,
    ).length,
    0,
  );
});

/* ------------------------- ③ 24h 窗口到期 ------------------------- */

// 开球 26h 前 → 近似结束恰在 24h 前（轮询窗口右边界）。
const WINDOW_EDGE_KICKOFF_MS = NOW - (24 * HOUR + 2 * HOUR);

check("③ 近似结束到 24h 整仍入选；24h+1min 停轮询", () => {
  const kickoff = new Date(WINDOW_EDGE_KICKOFF_MS).toISOString();
  eq(
    selectHighlightPollCandidates([makeRow({ utcTime: kickoff })], NOW).length,
    1,
    "24h 窗口边界（含）应入选",
  );
  eq(
    selectHighlightPollCandidates([makeRow({ utcTime: kickoff })], NOW + MIN)
      .length,
    0,
    "24h+1min 应停主动轮询",
  );
});

check("③ 24h 后 negativeTtlMs 回 6h；窗口内为 1h", () => {
  eq(
    negativeTtlMs(WINDOW_EDGE_KICKOFF_MS, NOW),
    HOUR,
    "开球后 26h 整（窗口内）应为 1h",
  );
  eq(
    negativeTtlMs(WINDOW_EDGE_KICKOFF_MS, NOW + MIN),
    6 * HOUR,
    "开球后 26h+1min（窗口结束）应回 6h 被动负缓存",
  );
});

/* ------------------------- ④ 重启恢复稳定性 ------------------------- */

check("④ 重启恢复：同一批 rows 重复派生结果稳定、保序、不重复", () => {
  const rows = [
    makeRow({ matchId: "b-match", fetchedAt: NOW - 3 * HOUR }),
    makeRow({ matchId: "a-match", fetchedAt: NOW - 2 * HOUR }),
    makeRow({ matchId: "c-matched", payload: POSITIVE }),
  ];
  const first = selectHighlightPollCandidates(rows, NOW);
  const second = selectHighlightPollCandidates(rows, NOW);
  eq(matchIds(first).join(","), "b-match,a-match", "应保持输入顺序并过滤正缓存");
  eq(matchIds(second).join(","), "b-match,a-match", "重复调用（模拟重启）结果一致");
  eq(first.length, 2, "只应选中 2 条负缓存");
  eq(new Set(matchIds(first)).size, 2, "同一场不应重复入选");
});

/* ----------------------------- ⑤ 边界 ----------------------------- */

check("⑤ payload 非法 / 结构不对 → 不入选", () => {
  eq(
    selectHighlightPollCandidates([makeRow({ payload: "{not-json" })], NOW).length,
    0,
  );
  eq(selectHighlightPollCandidates([makeRow({ payload: "null" })], NOW).length, 0);
  eq(
    selectHighlightPollCandidates(
      [makeRow({ payload: JSON.stringify({ matched: false }) })],
      NOW,
    ).length,
    0,
    "缺 source 字段的 JSON 不算合法 HighlightResult",
  );
  eq(
    selectHighlightPollCandidates(
      [makeRow({ payload: JSON.stringify({ matched: "false", source: "hoofoot" }) })],
      NOW,
    ).length,
    0,
    "matched 非 boolean 不算合法 HighlightResult",
  );
});

check("⑤ 队名缺失 / 空白 → 不入选", () => {
  eq(selectHighlightPollCandidates([makeRow({ homeName: null })], NOW).length, 0);
  eq(selectHighlightPollCandidates([makeRow({ awayName: null })], NOW).length, 0);
  eq(selectHighlightPollCandidates([makeRow({ homeName: "  " })], NOW).length, 0);
  eq(selectHighlightPollCandidates([makeRow({ awayName: "" })], NOW).length, 0);
});

check("⑤ 开球时间解析失败 → 不入选", () => {
  eq(selectHighlightPollCandidates([makeRow({ utcTime: null })], NOW).length, 0);
  eq(selectHighlightPollCandidates([makeRow({ utcTime: "" })], NOW).length, 0);
  eq(
    selectHighlightPollCandidates([makeRow({ utcTime: "not-a-date" })], NOW)
      .length,
    0,
  );
});

check("⑤ 未到近似结束（开球+2h）→ 不入选；一到点即入选", () => {
  // 开球后 1h：距离近似结束还有 1h。
  eq(
    selectHighlightPollCandidates(
      [makeRow({ utcTime: new Date(NOW - HOUR).toISOString() })],
      NOW,
    ).length,
    0,
  );
  // 开球后正好 2h：now === endedAt → 入选。
  eq(
    selectHighlightPollCandidates(
      [makeRow({ utcTime: new Date(NOW - 2 * HOUR).toISOString() })],
      NOW,
    ).length,
    1,
  );
  // 开球后 2h-1ms：还差 1ms 到 endedAt → 不入选。
  eq(
    selectHighlightPollCandidates(
      [makeRow({ utcTime: new Date(NOW - 2 * HOUR + 1).toISOString() })],
      NOW,
    ).length,
    0,
  );
});

check("⑤ 空输入 → 空数组；混合非法行只留合法行", () => {
  eq(selectHighlightPollCandidates([], NOW).length, 0);
  eq(
    selectHighlightPollCandidates(
      [
        makeRow({ homeName: null }),
        makeRow({ matchId: "ok", payload: NEGATIVE }),
      ],
      NOW,
    ).length,
    1,
  );
});

/* ------------------------ ⑥ negativeTtlMs ------------------------ */

check("⑥ negativeTtlMs：无法解析开球时间 → 6h", () => {
  eq(negativeTtlMs(null, NOW), 6 * HOUR);
  eq(negativeTtlMs(Number.NaN, NOW), 6 * HOUR);
});

check("⑥ negativeTtlMs：赛前/赛中（未到近似结束）→ 仍 6h", () => {
  eq(negativeTtlMs(NOW, NOW), 6 * HOUR, "开球瞬间未到近似结束，不进入轮询档");
  eq(negativeTtlMs(NOW - HOUR, NOW), 6 * HOUR, "开球后 1h 仍在比赛中");
});

check("⑥ negativeTtlMs：一到近似结束（开球+2h）→ 1h，窗口内保持 1h", () => {
  eq(negativeTtlMs(NOW - 2 * HOUR, NOW), HOUR, "近似结束时刻边界 → 1h");
  eq(negativeTtlMs(NOW - 5 * HOUR, NOW), HOUR, "窗口内 → 1h");
});

check("⑥ negativeTtlMs：26h 边界仍 1h，26h+1ms / 27h → 6h", () => {
  const kickoff = NOW - 26 * HOUR;
  eq(negativeTtlMs(kickoff, NOW), HOUR, "开球后 26h 整（<= 边界）应为 1h");
  eq(negativeTtlMs(kickoff, NOW + 1), 6 * HOUR, "开球后 26h+1ms 应回 6h");
  eq(negativeTtlMs(NOW - 27 * HOUR, NOW), 6 * HOUR, "开球后 27h 应回 6h");
});

/* ------------------------------- 汇总 ------------------------------- */

const total = pass + failures.length;
console.log("");
console.log(
  `SUMMARY  pass=${pass} fail=${failures.length} total=${total} asserts=${assertCount}`,
);

if (assertCount < 20) {
  console.error(`[test-highlight-poll] 断言数 ${assertCount} < 20，覆盖不足`);
  process.exit(1);
}
if (failures.length) {
  for (const f of failures) console.error(`\n[${f.name}]\n${f.err?.stack ?? f.err}`);
  process.exit(1);
}
process.exit(0);
