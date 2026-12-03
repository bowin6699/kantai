#!/usr/bin/env node
/**
 * `lib/matchTtlPure.ts` 单元测试（Round 37；Round 37.5 增补反例）。
 *
 * 覆盖三类线上事故：
 *   1. 大小写：ingest 写的是大写 "LIVE"，旧代码判 "live" → 直播 20s 分支永不命中；
 *   2. 开球窗口：开球前后 15 分钟（含「已过开球但仍未 started」）必须 20s，
 *      否则详情页会复用十几分钟前的赛前 JSON（「刚开球却显示未开赛」）；
 *   3. Round 37.5（G6）150min 悬崖 + HT 漏归一：
 *      - 旧实现在开球 150min 后把任何非终态一律退回 1800s（LIVE 补时/加时、
 *        推迟开球场次都会突然长缓存）；
 *      - 旧归一化不认 HT / 半场写法（归成 OTHER），中场休息时同样退化成长缓存。
 *      现要求：LIVE/HT 无论开球多久恒 20s；推迟开球（NS）开球后 0–240min 也是
 *      20s，240–720min 平滑到 300s，>720min 才 600s。
 *
 * 运行：node --experimental-strip-types scripts/test-match-ttl.mjs
 * 退出码：0 全过 / 1 有失败
 */

import assert from "node:assert/strict";
import {
  MATCH_DETAILS_CANCELLED_REVALIDATE,
  MATCH_DETAILS_FINISHED_REVALIDATE,
  MATCH_DETAILS_KICKOFF_WINDOW_MS,
  MATCH_DETAILS_LIVE_REVALIDATE,
  MATCH_DETAILS_POSTPONED_REVALIDATE,
  MATCH_DETAILS_POSTPONED_STALE_REVALIDATE,
  MATCH_DETAILS_UNKNOWN_REVALIDATE,
  matchDetailsRevalidateFor,
  matchDetailsTtlMs,
  normalizeMatchStatus,
} from "../lib/matchTtlPure.ts";

let pass = 0;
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

const MIN = 60_000;
const HOUR = 3_600_000;
const NOW = Date.parse("2026-11-30T12:00:00Z");
const kickoffIn = (ms) => NOW + ms;

// ---------------------------------------------------------------- 状态归一化
check("normalizeMatchStatus: LIVE 各种写法都归一到 LIVE（大小写 bug 回归）", () => {
  for (const s of ["LIVE", "live", "Live", " in_play ", "InPlay", "in-play"]) {
    assert.equal(normalizeMatchStatus(s), "LIVE", `${JSON.stringify(s)} 应归一为 LIVE`);
  }
});

check("normalizeMatchStatus: 完赛/取消/未开赛/未知", () => {
  for (const s of ["FT", "ft", "AET", "pen", "Finished"]) {
    assert.equal(normalizeMatchStatus(s), "FT", `${s} 应归一为 FT`);
  }
  for (const s of ["CANCELLED", "cancelled", "CANC", "Canceled"]) {
    assert.equal(normalizeMatchStatus(s), "CANCELLED", `${s} 应归一为 CANCELLED`);
  }
  for (const s of ["NS", "NotStarted", "scheduled", "", null, undefined]) {
    assert.equal(normalizeMatchStatus(s), "NS", `${String(s)} 应归一为 NS`);
  }
  // Round 37.5 Review 加固：真实上游 reason.short 的写法（AW/PP/Can/Ab）不能落 OTHER。
  for (const s of ["CANCELLED", "cancelled", "CANC", "CAN", "Cancelled", "Abandoned", "AB", "PP"]) {
    assert.equal(normalizeMatchStatus(s), "CANCELLED", `${s} 应归一为 CANCELLED`);
  }
  for (const s of ["AW", "Awarded", "aw"]) assert.equal(normalizeMatchStatus(s), "FT", `${s} 应归一为 FT`);
  assert.equal(normalizeMatchStatus("Postponed"), "OTHER");
  assert.equal(normalizeMatchStatus("TBD"), "OTHER");
  assert.equal(normalizeMatchStatus("UnknownStatus"), "OTHER");
});

// ---------------------------------------------------------------- 直播/完赛
check("LIVE（大写，历史 bug 场景）→ 20s", () => {
  assert.equal(matchDetailsRevalidateFor("LIVE", kickoffIn(-30 * MIN), NOW), MATCH_DETAILS_LIVE_REVALIDATE);
});

check("live（小写）→ 20s", () => {
  assert.equal(matchDetailsRevalidateFor("live", kickoffIn(-30 * MIN), NOW), MATCH_DETAILS_LIVE_REVALIDATE);
});

check("FT → 6h（Round 30 秒开：完赛不再高频回源）", () => {
  assert.equal(matchDetailsRevalidateFor("FT", kickoffIn(-3 * HOUR), NOW), MATCH_DETAILS_FINISHED_REVALIDATE);
  assert.equal(MATCH_DETAILS_FINISHED_REVALIDATE, 21_600);
});

check("CANCELLED → 30min", () => {
  assert.equal(
    matchDetailsRevalidateFor("cancelled", kickoffIn(-1 * HOUR), NOW),
    MATCH_DETAILS_CANCELLED_REVALIDATE,
  );
});

check("本地无记录（kickoff 未知）→ 120s", () => {
  assert.equal(matchDetailsRevalidateFor(null, null, NOW), MATCH_DETAILS_UNKNOWN_REVALIDATE);
  assert.equal(matchDetailsRevalidateFor("NS", Number.NaN, NOW), MATCH_DETAILS_UNKNOWN_REVALIDATE);
});

// ---------------------------------------------------------------- 开球窗口（核心）
check("开球前 10 分钟（未开赛）→ 20s（原 60s）", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(10 * MIN), NOW), MATCH_DETAILS_LIVE_REVALIDATE);
});

check("开球前 1 分钟 → 20s", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(1 * MIN), NOW), MATCH_DETAILS_LIVE_REVALIDATE);
});

check("已过开球 2 分钟但仍是 NS（状态滞后）→ 20s", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(-2 * MIN), NOW), MATCH_DETAILS_LIVE_REVALIDATE);
});

check("已过开球 14 分钟仍是 NS → 20s（窗口边界内）", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(-14 * MIN), NOW), MATCH_DETAILS_LIVE_REVALIDATE);
});

check("窗口边界：+15min 与 -15min 都是 20s", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(MATCH_DETAILS_KICKOFF_WINDOW_MS), NOW), 20);
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(-MATCH_DETAILS_KICKOFF_WINDOW_MS), NOW), 20);
});

// ---------------------------------------------------------------- 窗口外的分级
check("开球前 20 分钟 → 60s", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(20 * MIN), NOW), 60);
});

check("开球前 45 分钟 → 600s", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(45 * MIN), NOW), 600);
});

check("开球前 4 小时 → 1800s", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(4 * HOUR), NOW), 1_800);
});

check("已过开球 30 分钟但状态异常（推迟开球）→ 20s（Round 37.5：原 30s 档已取消）", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(-30 * MIN), NOW), 20);
});

check("已过开球 4 小时（240min 边界）仍是 NS → 20s（Round 37.5：取消 150min 悬崖）", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(-4 * HOUR), NOW), 20);
});

// ---------------------------------------------------------------- 内存 TTL
check("matchDetailsTtlMs: 直播 20s 档 → 20_000ms", () => {
  assert.equal(matchDetailsTtlMs("LIVE", kickoffIn(-10 * MIN), NOW), 20_000);
});

check("matchDetailsTtlMs: 完赛 → 6h", () => {
  assert.equal(matchDetailsTtlMs("FT", kickoffIn(-3 * HOUR), NOW), 6 * 3_600_000);
});

check("matchDetailsTtlMs: 下限 5s（防御异常入参）", () => {
  assert.equal(matchDetailsTtlMs("NS", kickoffIn(10 * MIN), NOW), 20_000);
  assert.ok(matchDetailsTtlMs(null, null, NOW) >= 5_000);
});

// ---------------------------------------------------------------- Round 37.5 反例
// 以下断言全部是「旧代码必挂」的反例：锁定 150min 悬崖与 HT 漏归一两个回归。

check("normalizeMatchStatus: HT / 半场写法一律归一为进行中（LIVE，Round 37.5 修复）", () => {
  for (const s of ["HT", "ht", "HalfTime", "Half-time", "Half time", "HALF_TIME", "H/T"]) {
    assert.equal(normalizeMatchStatus(s), "LIVE", `${JSON.stringify(s)} 应归一为进行中（LIVE）`);
  }
});

check("LIVE 开球后 155min / 200min / 300min 恒 20s（旧 150min 悬崖反例）", () => {
  for (const elapsedMin of [155, 200, 300]) {
    assert.equal(
      matchDetailsRevalidateFor("LIVE", kickoffIn(-elapsedMin * MIN), NOW),
      MATCH_DETAILS_LIVE_REVALIDATE,
      `LIVE 开球后 ${elapsedMin}min 必须 20s`,
    );
  }
  // kickoff 未知也不能退化：进行中状态本身就足以定档。
  assert.equal(matchDetailsRevalidateFor("LIVE", null, NOW), MATCH_DETAILS_LIVE_REVALIDATE);
});

check("HT 开球后 200min 恒 20s（中场不能退回长缓存）", () => {
  for (const s of ["HT", "HalfTime", "Half-time", "Half time"]) {
    assert.equal(
      matchDetailsRevalidateFor(s, kickoffIn(-200 * MIN), NOW),
      MATCH_DETAILS_LIVE_REVALIDATE,
      `${s} 开球后 200min 必须 20s`,
    );
  }
  assert.equal(matchDetailsTtlMs("HT", kickoffIn(-200 * MIN), NOW), 20_000);
});

check("NOT_STARTED 推迟开球 30min / 155min / 239min 一律 20s（240min 内不降级）", () => {
  for (const elapsedMin of [30, 155, 239]) {
    assert.equal(
      matchDetailsRevalidateFor("NS", kickoffIn(-elapsedMin * MIN), NOW),
      MATCH_DETAILS_LIVE_REVALIDATE,
      `NS 开球后 ${elapsedMin}min 必须 20s`,
    );
  }
  // 240min 边界仍属「0–240 分钟内」。
  assert.equal(matchDetailsRevalidateFor("NotStarted", kickoffIn(-240 * MIN), NOW), 20);
});

check("NOT_STARTED 推迟 241min → 300s 档（240min 后平滑回落，不断崖）", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(-241 * MIN), NOW), 300);
  assert.equal(MATCH_DETAILS_POSTPONED_REVALIDATE, 300);
});

check("推迟 720min 仍 300s；721min → 600s 档（12h 后最低频）", () => {
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(-720 * MIN), NOW), 300);
  assert.equal(matchDetailsRevalidateFor("NS", kickoffIn(-721 * MIN), NOW), 600);
  assert.equal(MATCH_DETAILS_POSTPONED_STALE_REVALIDATE, 600);
  // 其它非终态（Postponed 等）走同一回落档，不在别的状态上留新悬崖。
  assert.equal(matchDetailsRevalidateFor("Postponed", kickoffIn(-241 * MIN), NOW), 300);
});

check("FT 无论开球多久 → 21600s（300min 反例仍 6h）", () => {
  for (const elapsedMin of [300, 1_500]) {
    assert.equal(
      matchDetailsRevalidateFor("FT", kickoffIn(-elapsedMin * MIN), NOW),
      MATCH_DETAILS_FINISHED_REVALIDATE,
      `FT 开球后 ${elapsedMin}min 应保持 6h`,
    );
  }
  assert.equal(MATCH_DETAILS_FINISHED_REVALIDATE, 21_600);
});

check("无 kickoff / NaN 仍 120s（状态无法定档时的兜底不回归）", () => {
  assert.equal(matchDetailsRevalidateFor("NS", null, NOW), 120);
  assert.equal(matchDetailsRevalidateFor("NS", Number.NaN, NOW), 120);
  assert.equal(matchDetailsRevalidateFor("OTHER", null, NOW), 120);
  assert.equal(matchDetailsRevalidateFor(undefined, null, NOW), 120);
  assert.equal(MATCH_DETAILS_UNKNOWN_REVALIDATE, 120);
});

// ---------------------------------------------------------------- 汇总
const total = pass + failures.length;
console.log("");
console.log(`SUMMARY  pass=${pass} fail=${failures.length} total=${total}`);
if (failures.length) {
  for (const f of failures) console.error(`\n[${f.name}]\n${f.err?.stack ?? f.err}`);
  process.exit(1);
}
process.exit(0);
