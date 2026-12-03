#!/usr/bin/env node
/**
 * `lib/format.ts` 中 `siteMatchDate()` 的单元测试（Round 38）。
 *
 * 背景：首页列表数据按 FotMob 的 `data/matches?date=D`（UTC 日历日桶）取，
 * 导致北京时间次日凌晨 00:00–07:59 的未开赛场次落在前一天列表里；旧实现只
 * 显示单行 `04:00`，容易被读成「昨晚已踢完」。`siteMatchDate()` 显式 +8h 后
 * 只用 getUTC* 取数，把时间戳拆成 { ymd, md, hhmm } 供双行显示。
 *
 * 覆盖（12 组边界）：
 *   1. 20:00Z → 次日 04:00（核心跨日场景）
 *   2. 15:59:59Z → 当日 23:59（跨日前一秒）
 *   3. 16:00:00Z → 次日 00:00（UTC 日历日边界，北京日界）
 *   4. 12-31T16:30Z → 跨年 20270101 / 01/01 / 00:30
 *   5. 数字毫秒时间戳（Date.parse(...)）与字符串结果一致
 *   6. 数字毫秒恰好落在日界（16:00:00Z）→ 次日 00:00
 *   7. 月末边界 11-30T16:00:00Z → 12 月 1 日 00:00
 *   8. 闰年 02-28T16:00:00Z → 02/29 00:00（2028 是闰年）
 *   9. 带 +08:00 偏移的 ISO 字符串 → 与等价 Z 时间一致
 *  10. null / undefined / "" → null
 *  11. "not-a-date" → null
 *  12. NaN / Infinity / -Infinity → null
 *
 * 运行：node --experimental-strip-types scripts/test-site-match-date.mjs
 * 退出码：0 全过 / 1 有失败
 */

import assert from "node:assert/strict";
import { siteMatchDate } from "../lib/format.ts";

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

// ---------------------------------------------------------------- 1. 核心跨日
check("2026-12-01T20:00:00Z → 20261202 / 12/02 / 04:00（北京次日凌晨）", () => {
  assert.deepEqual(siteMatchDate("2026-12-01T20:00:00Z"), {
    ymd: "20261202",
    md: "12/02",
    hhmm: "04:00",
  });
});

// ---------------------------------------------------------------- 2. 跨日前一秒
check("2026-12-01T15:59:59Z → 20261201 / 12/01 / 23:59（不得提前跨日）", () => {
  assert.deepEqual(siteMatchDate("2026-12-01T15:59:59Z"), {
    ymd: "20261201",
    md: "12/01",
    hhmm: "23:59",
  });
});

// ---------------------------------------------------------------- 3. 北京日界
check("2026-12-01T16:00:00Z → 20261202 / 12/02 / 00:00（UTC 日桶 vs 北京日界）", () => {
  assert.deepEqual(siteMatchDate("2026-12-01T16:00:00Z"), {
    ymd: "20261202",
    md: "12/02",
    hhmm: "00:00",
  });
});

// ---------------------------------------------------------------- 4. 跨年
check("2026-12-31T16:30:00Z → 20270101 / 01/01 / 00:30（跨年补零）", () => {
  assert.deepEqual(siteMatchDate("2026-12-31T16:30:00Z"), {
    ymd: "20270101",
    md: "01/01",
    hhmm: "00:30",
  });
});

// ---------------------------------------------------------------- 5. 数字毫秒
check("数字毫秒时间戳 Date.parse(\"2026-12-01T20:00:00Z\") 与字符串结果一致", () => {
  const ms = Date.parse("2026-12-01T20:00:00Z");
  assert.equal(typeof ms, "number");
  assert.deepEqual(siteMatchDate(ms), {
    ymd: "20261202",
    md: "12/02",
    hhmm: "04:00",
  });
});

// ---------------------------------------------------------------- 6. 数字毫秒日界
check("数字毫秒恰好 16:00:00Z 日界 → 20261202 / 12/02 / 00:00", () => {
  assert.deepEqual(siteMatchDate(Date.parse("2026-12-01T16:00:00Z")), {
    ymd: "20261202",
    md: "12/02",
    hhmm: "00:00",
  });
});

// ---------------------------------------------------------------- 7. 月末
check("2026-11-30T16:00:00Z → 20261201 / 12/01 / 00:00（月末进月）", () => {
  assert.deepEqual(siteMatchDate("2026-11-30T16:00:00Z"), {
    ymd: "20261201",
    md: "12/01",
    hhmm: "00:00",
  });
});

// ---------------------------------------------------------------- 8. 闰年
check("2028-02-28T16:00:00Z → 20280229 / 02/29 / 00:00（闰年 2 月 29 日）", () => {
  assert.deepEqual(siteMatchDate("2028-02-28T16:00:00Z"), {
    ymd: "20280229",
    md: "02/29",
    hhmm: "00:00",
  });
});

// ---------------------------------------------------------------- 9. 带偏移
check("2026-12-02T04:00:00+08:00 与等价 Z 时间结果一致（04:00 北京）", () => {
  assert.deepEqual(siteMatchDate("2026-12-02T04:00:00+08:00"), {
    ymd: "20261202",
    md: "12/02",
    hhmm: "04:00",
  });
});

// ---------------------------------------------------------------- 10-12. 非法入参
check("null / undefined / \"\" → null", () => {
  assert.equal(siteMatchDate(null), null);
  assert.equal(siteMatchDate(undefined), null);
  assert.equal(siteMatchDate(""), null);
});

check("\"not-a-date\" → null", () => {
  assert.equal(siteMatchDate("not-a-date"), null);
});

check("NaN / Infinity / -Infinity（数字与字符串）→ null", () => {
  assert.equal(siteMatchDate(Number.NaN), null);
  assert.equal(siteMatchDate(Number.POSITIVE_INFINITY), null);
  assert.equal(siteMatchDate(Number.NEGATIVE_INFINITY), null);
  assert.equal(siteMatchDate("not-a-date"), null);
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
