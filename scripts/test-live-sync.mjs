#!/usr/bin/env node
/**
 * `lib/matchLiveSyncPure.ts` 的纯断言单测（Round 37.5 / G1+G4+G5）。
 *
 * 覆盖两类线上风险：
 *   1. 轮询间隔：终态/null、非法 kickoff（绝不 NaN、绝不低于 5s）、开球前 15min
 *      窗口边界、开球后 0–2min 未 started 的 5s 快重试、>2min 降频 25s；
 *   2. 内容指纹：同输入稳定、对「比分 / 分钟 / 状态」变化敏感、缺值固定占位。
 *
 * 运行：node --experimental-strip-types scripts/test-live-sync.mjs
 * 退出码：0 全过 / 1 有失败
 */

import assert from "node:assert/strict";
import {
  FINGERPRINT_MISSING,
  LATE_RETRY_MS,
  LIVE_POLL_MS,
  MAX_TIMER_MS,
  NORMALIZED_LIVE_STATUSES,
  PRE_KICKOFF_LEAD_MS,
  clampPollDelayMs,
  computeMatchFingerprint,
  computeNextPollDelayMs,
  normalizeLiveStatus,
} from "../lib/matchLiveSyncPure.ts";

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

// ================================================================ 指纹
check("指纹：相同输入多次计算结果稳定（无时间戳/随机数）", () => {
  const input = {
    status: "LIVE",
    started: true,
    finished: false,
    homeScore: 2,
    awayScore: 1,
    minuteText: "45'+2",
  };
  const a = computeMatchFingerprint(input);
  const b = computeMatchFingerprint({ ...input });
  assert.equal(a, b, "同一输入两次应得到同一指纹");
  assert.equal(computeMatchFingerprint(input), a, "第三次调用也应一致");
  assert.ok(a.startsWith("mls-v1|"), `指纹应带版本前缀，实际 ${a}`);
  assert.ok(!/[0-9]{13}/.test(a), `指纹不应包含 13 位时间戳，实际 ${a}`);
});

check("指纹：包含 status/started/finished/双方比分/分钟文案", () => {
  const fp = computeMatchFingerprint({
    status: "LIVE",
    started: true,
    finished: false,
    homeScore: 2,
    awayScore: 1,
    minuteText: "45'+2",
  });
  for (const needle of [
    "status=LIVE",
    "started=1",
    "finished=0",
    "home=2",
    "away=1",
    "minute=45'+2",
  ]) {
    assert.ok(fp.includes(needle), `指纹应包含 ${needle}，实际 ${fp}`);
  }
});

check("指纹：比分变化 → 指纹变化（主队/客队分别敏感）", () => {
  const base = { status: "LIVE", started: true, finished: false, minuteText: "60'" };
  const h2a1 = computeMatchFingerprint({ ...base, homeScore: 2, awayScore: 1 });
  const h3a1 = computeMatchFingerprint({ ...base, homeScore: 3, awayScore: 1 });
  const h2a2 = computeMatchFingerprint({ ...base, homeScore: 2, awayScore: 2 });
  assert.notEqual(h2a1, h3a1, "主队比分变化必须产生新指纹");
  assert.notEqual(h2a1, h2a2, "客队比分变化必须产生新指纹");
});

check("指纹：分钟文案变化 → 指纹变化", () => {
  const base = { status: "LIVE", started: true, finished: false, homeScore: 1, awayScore: 0 };
  const m45 = computeMatchFingerprint({ ...base, minuteText: "45'" });
  const m46 = computeMatchFingerprint({ ...base, minuteText: "46'" });
  const withStoppage = computeMatchFingerprint({ ...base, minuteText: "45'+1" });
  assert.notEqual(m45, m46, "45' → 46' 必须产生新指纹");
  assert.notEqual(m45, withStoppage, "45' → 45'+1 必须产生新指纹");
});

check("指纹：状态变化 → 指纹变化（未开赛→直播→完赛互不相同）", () => {
  const base = { started: false, finished: false, homeScore: 0, awayScore: 0, minuteText: "" };
  const nsfp = computeMatchFingerprint({ ...base, status: "NS" });
  const livefp = computeMatchFingerprint({ ...base, status: "LIVE" });
  const ftfp = computeMatchFingerprint({ ...base, status: "FT" });
  assert.notEqual(nsfp, livefp);
  assert.notEqual(livefp, ftfp);
  assert.notEqual(nsfp, ftfp);
});

check("指纹：缺值使用固定占位符（null/undefined/空串一致且稳定）", () => {
  const empty = computeMatchFingerprint({});
  const nulls = computeMatchFingerprint({
    status: null,
    started: null,
    finished: null,
    homeScore: null,
    awayScore: null,
    minuteText: null,
  });
  const blanks = computeMatchFingerprint({
    status: "",
    homeScore: "",
    awayScore: "",
    minuteText: "   ",
  });
  assert.equal(empty, nulls, "{} 与全 null 应得到同一指纹");
  assert.equal(empty, blanks, "空串/空白应等同缺值");
  for (const needle of [
    `status=${FINGERPRINT_MISSING}`,
    `started=${FINGERPRINT_MISSING}`,
    `finished=${FINGERPRINT_MISSING}`,
    `home=${FINGERPRINT_MISSING}`,
    `away=${FINGERPRINT_MISSING}`,
    `minute=${FINGERPRINT_MISSING}`,
  ]) {
    assert.ok(empty.includes(needle), `缺值指纹应包含 ${needle}，实际 ${empty}`);
  }
});

check("指纹：状态大小写/别名不抖动（LIVE 与 in_play 指纹一致）", () => {
  const live = computeMatchFingerprint({ status: "LIVE", started: true, finished: false });
  const alias = computeMatchFingerprint({ status: " in_play ", started: true, finished: false });
  assert.equal(live, alias, "归一化后同一状态不应触发无意义刷新");
});

check("指纹：数字比分与字符串比分等价归一", () => {
  const num = computeMatchFingerprint({ status: "FT", finished: true, homeScore: 2, awayScore: 1 });
  const str = computeMatchFingerprint({ status: "FT", finished: true, homeScore: "2", awayScore: "1" });
  assert.equal(num, str);
});

// ================================================================ 状态归一化
check("normalizeLiveStatus：LIVE / InPlay 各种写法 → LIVE", () => {
  for (const s of ["LIVE", "live", "Live", " in_play ", "InPlay", "in-play", "in progress"]) {
    assert.equal(normalizeLiveStatus(s), "LIVE", `${JSON.stringify(s)} 应归一为 LIVE`);
  }
});

check("normalizeLiveStatus：HT（Half-time）→ HT", () => {
  for (const s of ["HT", "ht", "Half-time", "Half Time", "HALF_TIME", "halftime", "Half"]) {
    assert.equal(normalizeLiveStatus(s), "HT", `${JSON.stringify(s)} 应归一为 HT`);
  }
});

check("normalizeLiveStatus：FT / Finished → FT", () => {
  for (const s of ["FT", "ft", "Full-Time", "full time", "Finished", "FINISHED"]) {
    assert.equal(normalizeLiveStatus(s), "FT", `${JSON.stringify(s)} 应归一为 FT`);
  }
});

check("normalizeLiveStatus：AET / PEN → AET、PEN", () => {
  for (const s of ["AET", "aet", "After Extra Time", "after-extra-time"]) {
    assert.equal(normalizeLiveStatus(s), "AET", `${JSON.stringify(s)} 应归一为 AET`);
  }
  for (const s of ["PEN", "pen", "Penalties", "Penalty Shootout", "shootout"]) {
    assert.equal(normalizeLiveStatus(s), "PEN", `${JSON.stringify(s)} 应归一为 PEN`);
  }
});

check("normalizeLiveStatus：CANCELLED / Abandoned → CANCELLED", () => {
  for (const s of ["CANCELLED", "cancelled", "CANC", "Canceled", "Abandoned", "abandoned"]) {
    assert.equal(normalizeLiveStatus(s), "CANCELLED", `${JSON.stringify(s)} 应归一为 CANCELLED`);
  }
});

check("normalizeLiveStatus：POSTPONED → POSTPONED", () => {
  for (const s of ["POSTPONED", "postponed", "Postponement"]) {
    assert.equal(normalizeLiveStatus(s), "POSTPONED", `${JSON.stringify(s)} 应归一为 POSTPONED`);
  }
});

check("normalizeLiveStatus：NS / NotStarted / Scheduled / 空值 → NOT_STARTED", () => {
  for (const s of ["NS", "NotStarted", "not_started", "Not Started", "Scheduled", "Timed", "", null, undefined]) {
    assert.equal(normalizeLiveStatus(s), "NOT_STARTED", `${JSON.stringify(s)} 应归一为 NOT_STARTED`);
  }
});

check("normalizeLiveStatus：未知写法 → OTHER，且结果始终在 NORMALIZED 集合内", () => {
  assert.equal(normalizeLiveStatus("something-weird"), "OTHER");
  assert.equal(normalizeLiveStatus("OTHER"), "OTHER");
  for (const s of ["LIVE", "HT", "FT", "AET", "PEN", "CANCELLED", "POSTPONED", "NS", "wat"]) {
    assert.ok(NORMALIZED_LIVE_STATUSES.includes(normalizeLiveStatus(s)), `${s} 的结果必须在 NORMALIZED 集合内`);
  }
});

// ================================================================ 轮询间隔
check("轮询：kickoffMs 缺失/非法 → 25000，无 NaN、不低于 5000", () => {
  const invalidKickoffs = [
    undefined,
    null,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Date.parse(""),
    Date.parse("not-a-date"),
  ];
  for (const kickoffMs of invalidKickoffs) {
    const delay = computeNextPollDelayMs({ now: NOW, kickoffMs, started: false, finished: false, status: "NS" });
    assert.equal(delay, LIVE_POLL_MS, `kickoff=${String(kickoffMs)} 应回退到 25s`);
    assert.ok(Number.isFinite(delay), `kickoff=${String(kickoffMs)} 不得产出 NaN`);
    assert.ok(delay >= 5_000, `kickoff=${String(kickoffMs)} 不得低于 5s`);
  }
});

check("轮询：距开球 >15min → null（不轮询）", () => {
  for (const offset of [16 * MIN, 30 * MIN, 3 * HOUR]) {
    assert.equal(
      computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(offset), started: false, finished: false, status: "NS" }),
      null,
      `距开球 ${offset / MIN}min 应为 null`,
    );
  }
});

check("轮询：开球前 10min → 25000；边界正好 -15min → 25000", () => {
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(10 * MIN), started: false, finished: false, status: "NS" }),
    LIVE_POLL_MS,
  );
  assert.equal(
    computeNextPollDelayMs({
      now: NOW,
      kickoffMs: kickoffIn(PRE_KICKOFF_LEAD_MS),
      started: false,
      finished: false,
      status: "NS",
    }),
    LIVE_POLL_MS,
    "窗口左边界（-15min）应进入 25s 档",
  );
});

check("轮询：开球后 1min 未 started → 5000；边界 +2min → 5000", () => {
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(-1 * MIN), started: false, finished: false, status: "NS" }),
    LATE_RETRY_MS,
    "开球后 1min 仍 !started 应 5s 快重试",
  );
  assert.equal(
    computeNextPollDelayMs({
      now: NOW,
      kickoffMs: kickoffIn(-2 * MIN),
      started: false,
      finished: false,
      status: "NS",
    }),
    LATE_RETRY_MS,
    "快速重试窗口右边界（+2min）仍应 5s",
  );
});

check("轮询：开球后 5min 未 started → 25000", () => {
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(-5 * MIN), started: false, finished: false, status: "NS" }),
    LIVE_POLL_MS,
    "过了 2min 快重试窗口仍未 started 应降频 25s",
  );
});

check("轮询：LIVE / HT 进行中 → 25000（即使 started 缺省）", () => {
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(-30 * MIN), started: true, finished: false, status: "LIVE" }),
    LIVE_POLL_MS,
  );
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(-1 * MIN), started: false, status: "live" }),
    LIVE_POLL_MS,
    "status=LIVE 时不应落入 5s 未开赛重试",
  );
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(-45 * MIN), finished: false, status: "Half-time" }),
    LIVE_POLL_MS,
    "HT 中场也应 25s 心跳",
  );
});

check("轮询：started 且未 finished → 25000", () => {
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(-3 * HOUR), started: true, finished: false, status: null }),
    LIVE_POLL_MS,
  );
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(5 * MIN), started: true, finished: false, status: "OTHER" }),
    LIVE_POLL_MS,
  );
});

check("轮询：FT/AET/PEN/CANCELLED/POSTPONED 及 finished=true → null", () => {
  for (const status of ["FT", "ft", "AET", "PEN", "CANCELLED", "Abandoned", "POSTPONED", "postponed"]) {
    assert.equal(
      computeNextPollDelayMs({ now: NOW, kickoffMs: kickoffIn(-3 * HOUR), started: true, finished: null, status }),
      null,
      `status=${status} 属终态/无需轮询，应为 null`,
    );
  }
  assert.equal(
    computeNextPollDelayMs({ now: NOW, kickoffMs: Number.NaN, started: false, finished: true, status: "NS" }),
    null,
    "finished=true 即使 kickoff 非法也必须优先返回 null",
  );
});

check("轮询：非法 now → 25000，不产出 NaN", () => {
  for (const now of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const delay = computeNextPollDelayMs({ now, kickoffMs: NOW, started: false, finished: false, status: "NS" });
    assert.equal(delay, LIVE_POLL_MS, `now=${String(now)} 应回退到 25s`);
    assert.ok(Number.isFinite(delay), `now=${String(now)} 不得产出 NaN`);
  }
});

check("轮询硬夹断：clampPollDelayMs 下限 5000 / 上限 2147483647", () => {
  assert.equal(clampPollDelayMs(0), LIVE_POLL_MS);
  assert.equal(clampPollDelayMs(4_999), LIVE_POLL_MS, "<5000 必须抬到 25s");
  assert.equal(clampPollDelayMs(5_000), 5_000, "5000 本身合法");
  assert.equal(clampPollDelayMs(Number.NaN), LIVE_POLL_MS);
  assert.equal(clampPollDelayMs(Number.POSITIVE_INFINITY), LIVE_POLL_MS);
  assert.equal(clampPollDelayMs(-1), LIVE_POLL_MS);
  assert.equal(clampPollDelayMs(3_000_000_000), MAX_TIMER_MS, "超过 2^31-1 必须夹断");
  assert.equal(MAX_TIMER_MS, 2_147_483_647);
  assert.equal(clampPollDelayMs(12_345.9), 12_345, "延迟取整，避免小数 setTimeout");
});

check("轮询矩阵：任意组合的输出只能是 null 或 [5000, 2147483647] 的整数", () => {
  const statuses = [undefined, "NS", "LIVE", "HT", "FT", "AET", "PEN", "cancelled", "postponed", "garbage"];
  const startedValues = [undefined, false, true];
  const finishedValues = [undefined, false, true];
  const offsets = [-3 * HOUR, -20 * MIN, -15 * MIN, -10 * MIN, -1 * MIN, 0, 1 * MIN, 2 * MIN, 5 * MIN, 3 * HOUR];
  const nowValues = [NOW, Number.NaN];
  let checked = 0;
  for (const status of statuses) {
    for (const started of startedValues) {
      for (const finished of finishedValues) {
        for (const offset of offsets) {
          for (const now of nowValues) {
            const delay = computeNextPollDelayMs({ now, kickoffMs: kickoffIn(offset), started, finished, status });
            checked += 1;
            if (delay === null) continue;
            assert.ok(Number.isFinite(delay) && Number.isInteger(delay), `输出必须是整数，实际 ${delay}`);
            assert.ok(delay >= 5_000 && delay <= MAX_TIMER_MS, `输出越界：${delay}`);
          }
        }
      }
    }
  }
  assert.equal(checked, 10 * 3 * 3 * 10 * 2, "矩阵组合数应为 1800");
});

// ================================================================ 汇总
const total = pass + failures.length;
console.log("");
console.log(`SUMMARY  pass=${pass} fail=${failures.length} total=${total}`);
if (failures.length) {
  for (const f of failures) console.error(`\n[${f.name}]\n${f.err?.stack ?? f.err}`);
  process.exit(1);
}
process.exit(0);
