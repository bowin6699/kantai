#!/usr/bin/env node
/**
 * Round 45 DateStrip 显示窗口单测（纯函数，零依赖，真代码导入）。
 *
 * 覆盖（对应 docs/round-45/01-datestrip-window.md 的边界合约）：
 *   A. 默认窗口 = [today-3, today+6]，恰好 10 天、连续、无重复；
 *   B. 选中日期在默认窗口内（含边界 today-3 / today+6）→ 窗口不变；
 *   C. 选中日期越界 → 窗口以选中日期为锚平移，选中日期落在窗口第 4 格（index 3）；
 *   D. 连续点击右箭头 15/30 次：每一步窗口都包含选中日期且为连续 10 天；
 *   E. 连续点击左箭头 15/30 次：同上；
 *   F. 跨月/跨年（12-28 → 次年 01-12）连续翻页每一步都正常；
 *   G. 快速左右交替 40 步：窗口始终包含选中日期、无空洞、无状态漂移；
 *   H. 今天/昨天/明天三个真实日历日期在默认窗口内存在（标签判定由渲染层按真实日期比较，
 *      不依赖窗口位置——本单测只锁定「日期本身可被窗口容纳」这一前提）。
 *
 * 运行：node --experimental-strip-types scripts/test-datestrip-window.mjs
 */
import assert from "node:assert/strict";
import {
  DATE_STRIP_WINDOW_SIZE,
  computeDateStripWindow,
  dayOfMonth,
  defaultDateStripWindow,
} from "../components/match/dateStripWindow.ts";

let passed = 0;
let failed = 0;
function ok(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}: ${e.message}`);
  }
}

const today = "20261204"; // 真实今天（2026-12-04）
const add = (ymd, n) => {
  const d = new Date(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)) + n);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
};
function assertContiguous10(win, label) {
  assert.equal(win.length, 10, `${label}: 窗口必须恰好 10 天`);
  for (let i = 1; i < win.length; i++) {
    assert.equal(win[i], add(win[i - 1], 1), `${label}: 窗口必须连续（${win[i - 1]}→${win[i]}）`);
  }
}

ok("A. 默认窗口 = today-3 … today+6，共 10 天连续", () => {
  const win = defaultDateStripWindow(today);
  assertContiguous10(win, "default");
  assert.equal(win[0], add(today, -3));
  assert.equal(win[9], add(today, 6));
  assert.equal(win.length, DATE_STRIP_WINDOW_SIZE);
});

ok("B. 选中在默认窗口内（今天 / today-3 / today+6）窗口不变", () => {
  const base = defaultDateStripWindow(today);
  for (const date of [today, add(today, -3), add(today, 6)]) {
    assert.deepEqual(computeDateStripWindow(today, date), base, `date=${date} 应保持默认窗口`);
  }
});

ok("C. 越界（today+7 / today-4）→ 选中日期固定落在窗口第 4 格", () => {
  for (const [date, expectStart] of [
    [add(today, 7), add(today, 4)],
    [add(today, 30), add(today, 27)],
    [add(today, -4), add(today, -7)],
    [add(today, -30), add(today, -33)],
  ]) {
    const win = computeDateStripWindow(today, date);
    assertContiguous10(win, `date=${date}`);
    assert.equal(win.indexOf(date), 3, `date=${date} 应在 index 3`);
    assert.equal(win[0], expectStart, `date=${date} 窗口起点`);
  }
});

ok("D. 连续右箭头 30 次：每一步窗口都包含选中日期", () => {
  let date = today;
  for (let i = 1; i <= 30; i++) {
    date = add(date, 1);
    const win = computeDateStripWindow(today, date);
    assertContiguous10(win, `右${i}`);
    assert.ok(win.includes(date), `右${i}: ${date} 必须可见`);
    assert.equal(new Set(win).size, 10, `右${i}: 无重复格子`);
  }
});

ok("E. 连续左箭头 30 次：每一步窗口都包含选中日期", () => {
  let date = today;
  for (let i = 1; i <= 30; i++) {
    date = add(date, -1);
    const win = computeDateStripWindow(today, date);
    assertContiguous10(win, `左${i}`);
    assert.ok(win.includes(date), `左${i}: ${date} 必须可见`);
    assert.equal(new Set(win).size, 10, `左${i}: 无重复格子`);
  }
});

ok("F. 跨月/跨年（20261228 起 15 步到 20270112）每一步正常", () => {
  const from = "20261228";
  let date = from;
  for (let i = 1; i <= 15; i++) {
    date = add(date, 1);
    const win = computeDateStripWindow(from, date);
    assertContiguous10(win, `跨年${i}`);
    assert.ok(win.includes(date), `跨年${i}: ${date} 必须可见`);
  }
  assert.equal(date, "20270112", "15 步后应到 2027-01-12");
});

ok("G. 快速左右交替 40 步：窗口始终健康、无漂移", () => {
  let date = today;
  const seq = [];
  for (let i = 0; i < 40; i++) seq.push(i % 3 === 0 ? -2 : i % 2 === 0 ? 1 : -1);
  for (const step of seq) {
    date = add(date, step);
    const win = computeDateStripWindow(today, date);
    assertContiguous10(win, `交替 ${step}`);
    assert.ok(win.includes(date), `交替: ${date} 必须可见`);
    assert.equal(new Set(win).size, 10);
  }
});

// 独立 oracle：用 UTC 毫秒运算（与被测的 Date 本地归一化不同路径）做交叉验证
const isoAdd = (ymd, n) => {
  const t = Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))) + n * 86400000;
  const d = new Date(t);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
};
const oracleWindow = (todayYmd, dateYmd) => {
  const dStart = isoAdd(todayYmd, -3);
  const dEnd = isoAdd(todayYmd, 6);
  const start = dateYmd >= dStart && dateYmd <= dEnd ? dStart : isoAdd(dateYmd, -3);
  return Array.from({ length: 10 }, (_, i) => isoAdd(start, i));
};

ok("I. 独立 UTC oracle 交叉验证：today 前后 120 天逐日一致", () => {
  for (let n = -120; n <= 120; n++) {
    const date = isoAdd(today, n);
    assert.deepEqual(computeDateStripWindow(today, date), oracleWindow(today, date), `offset=${n}`);
  }
});

ok("J. 年份/闰日边界：12-31、2027-02-28、2024-02-28→02-29→03-01", () => {
  // 12-31 的默认窗横跨同年/次年
  const ny = "20261231";
  const w = defaultDateStripWindow(ny);
  assertContiguous10(w, "12-31");
  assert.equal(w[0], "20261228");
  assert.equal(w[9], "20270106");
  // 2027 非闰年 02-28 + 1 天 = 03-01
  assert.equal(isoAdd("20270228", 1), "20270301");
  assert.ok(oracleWindow("20270227", "20270301").includes("20270228"));
  // 2024 闰日链路
  assert.equal(isoAdd("20240228", 1), "20240229");
  assert.equal(isoAdd("20240229", 1), "20240301");
  assert.ok(oracleWindow("20240201", "20240301").includes("20240229"));
});

ok("K. 非法输入兜底：非法 today → []，非法 date → 默认窗", () => {
  assert.deepEqual(computeDateStripWindow("not-a-date", "20261204"), []);
  assert.deepEqual(computeDateStripWindow(today, "2026-12-04"), defaultDateStripWindow(today));
  assert.deepEqual(computeDateStripWindow(today, ""), defaultDateStripWindow(today));
});

ok("H. 今天/昨天/明天都在默认窗口内（特殊标签的日期前提）", () => {
  const win = defaultDateStripWindow(today);
  for (const d of [add(today, -1), today, add(today, 1)]) {
    assert.ok(win.includes(d), `${d} 应在默认窗口内`);
  }
  assert.equal(dayOfMonth(today), 4);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
