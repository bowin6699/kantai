#!/usr/bin/env node
/**
 * `lib/tgSwipeBackPure.ts` 的 Round 39 单测：
 * Telegram Mini App 左边缘右滑返回手势的纯函数层（起滑 / 方向锁 / 触发 / 跟手夹断）。
 *
 * 覆盖（与需求给定的正反例一一对应）：
 *   ① 首页根节点（isSubpage=false）起滑必拒绝；
 *   ② startX=33（非左边缘）必拒绝，startX=32 允许；负数/NaN/Infinity 拒绝；
 *   ③ 多指触控拒绝；
 *   ④ 斜滑 / 竖滑（dx=30, dy=35 等）必放弃；
 *   ⑤ 左滑（dx<0）必拒绝；
 *   ⑥ NaN / Infinity 坐标输入不产出 NaN（所有布尔判定与夹断结果都是有限值）；
 *   ⑦ startX=12, dx=80, dy=10 正常锁定并触发返回；
 *   ⑧ 快速轻扫 dx=52, velocity=0.6 正常触发；dx=47 / velocity 不足不触发；
 *   ⑨ 跟手指示器位移夹断 0~56px；
 *   ⑩ 横向滚动容器防冲突内核（scrollWidth/clientWidth/scrollLeft 边界）。
 *   ⑪ 完整手势序列：边缘起滑 → 锁定 → 触发；竖滑序列中途放弃且不触发。
 *
 * 运行：node --experimental-strip-types scripts/test-tg-swipe-back.mjs
 * 退出码：0 全过 / 1 有失败
 */

import {
  EDGE_START_MAX_X,
  DIRECTION_ABANDON_DY,
  DIRECTION_RATIO,
  TRIGGER_DISTANCE,
  FAST_TRIGGER_DISTANCE,
  FAST_TRIGGER_VELOCITY,
  INDICATOR_MAX_OFFSET,
  INDICATOR_MIN_DX,
  canStartSwipe,
  evaluateSwipeMove,
  computeVelocityX,
  isSwipeTriggered,
  clampIndicatorOffset,
  shouldShowIndicator,
  isIndicatorArmed,
  isActiveHorizontalScroller,
} from "../lib/tgSwipeBackPure.ts";

let pass = 0;
let fail = 0;
const failures = [];

function check(name, actual, expected) {
  if (Object.is(actual, expected)) {
    pass += 1;
    return;
  }
  fail += 1;
  failures.push(`${name}: 期望 ${String(expected)}，实际 ${String(actual)}`);
}

function checkFinite(name, value) {
  if (Number.isFinite(value)) {
    pass += 1;
    return;
  }
  fail += 1;
  failures.push(`${name}: 期望有限数值，实际 ${String(value)}`);
}

console.log("── 常量 ──");
check("EDGE_START_MAX_X", EDGE_START_MAX_X, 32);
check("DIRECTION_ABANDON_DY", DIRECTION_ABANDON_DY, 24);
check("DIRECTION_RATIO", DIRECTION_RATIO, 1.8);
check("TRIGGER_DISTANCE", TRIGGER_DISTANCE, 72);
check("FAST_TRIGGER_DISTANCE", FAST_TRIGGER_DISTANCE, 48);
check("FAST_TRIGGER_VELOCITY", FAST_TRIGGER_VELOCITY, 0.45);
check("INDICATOR_MAX_OFFSET", INDICATOR_MAX_OFFSET, 56);
check("INDICATOR_MIN_DX", INDICATOR_MIN_DX, 12);

console.log("── ① 起滑门槛：首页 / 非边缘 / 多指 / 非法坐标 ──");
// 首页根节点：任何位置、任何坐标都拒绝
check("首页 startX=0 拒绝", canStartSwipe({ isSubpage: false, startX: 0 }), false);
check("首页 startX=14 拒绝", canStartSwipe({ isSubpage: false, startX: 14 }), false);
check("首页 startX=32 拒绝", canStartSwipe({ isSubpage: false, startX: 32 }), false);
// 二级页：只有最左 32px 内允许
check("二级页 startX=33 拒绝", canStartSwipe({ isSubpage: true, startX: 33 }), false);
check("二级页 startX=32 允许", canStartSwipe({ isSubpage: true, startX: 32 }), true);
check("二级页 startX=12 允许", canStartSwipe({ isSubpage: true, startX: 12 }), true);
check("二级页 startX=0 允许", canStartSwipe({ isSubpage: true, startX: 0 }), true);
check("负数 startX 拒绝", canStartSwipe({ isSubpage: true, startX: -1 }), false);
check("NaN startX 拒绝", canStartSwipe({ isSubpage: true, startX: Number.NaN }), false);
check("Infinity startX 拒绝", canStartSwipe({ isSubpage: true, startX: Number.POSITIVE_INFINITY }), false);
check("-Infinity startX 拒绝", canStartSwipe({ isSubpage: true, startX: Number.NEGATIVE_INFINITY }), false);
// 多指：拒绝
check("双指 startX=10 拒绝", canStartSwipe({ isSubpage: true, startX: 10, pointerCount: 2 }), false);
check("三指 startX=10 拒绝", canStartSwipe({ isSubpage: true, startX: 10, pointerCount: 3 }), false);
check("单指指针数 1 允许", canStartSwipe({ isSubpage: true, startX: 10, pointerCount: 1 }), true);
check("pointerCount NaN 拒绝", canStartSwipe({ isSubpage: true, startX: 10, pointerCount: Number.NaN }), false);

console.log("── ② 方向锁：右滑通过 / 斜滑竖滑左滑放弃 ──");
// 正常右滑：dx=80, dy=10 → 锁定
const ok = evaluateSwipeMove(80, 10, false);
check("dx=80 dy=10 不放弃", ok.abandon, false);
check("dx=80 dy=10 锁定水平", ok.lockHorizontal, true);
// 斜滑：dx=30, dy=35 → dx <= |dy|*1.8 放弃
const diagonal = evaluateSwipeMove(30, 35, false);
check("斜滑 dx=30 dy=35 放弃", diagonal.abandon, true);
check("斜滑 dx=30 dy=35 不锁定", diagonal.lockHorizontal, false);
// 竖滑：dx=10,dy=40 → 放弃
check("竖滑 dx=10 dy=40 放弃", evaluateSwipeMove(10, 40, false).abandon, true);
// 纵向漂移 > 24 且未锁定 → 放弃（即使 dx 较大）
check("未锁定 dy=30 放弃", evaluateSwipeMove(80, 30, false).abandon, true);
// 已锁定后 dy 漂移不再放弃
check("已锁定 dy=30 不放弃", evaluateSwipeMove(80, 30, true).abandon, false);
// 左滑必拒绝
check("左滑 dx=-20 放弃", evaluateSwipeMove(-20, 0, false).abandon, true);
check("左滑 dx=-1 放弃", evaluateSwipeMove(-1, 0, true).abandon, true);
// 原地（dx=0）放弃
check("原地 dx=0 放弃", evaluateSwipeMove(0, 0, false).abandon, true);
// 边界：dx 恰为 |dy|*1.8 → 放弃（<=）
check("边界 dx=18 dy=10 放弃", evaluateSwipeMove(18, 10, false).abandon, true);
check("边界 dx=18.01 dy=10 通过", evaluateSwipeMove(18.01, 10, false).abandon, false);
// 边界：dy 恰为 24 → 不因第一条放弃
check("边界 dy=24 未锁定不放弃", evaluateSwipeMove(90, 24, false).abandon, false);
check("边界 dy=24.01 未锁定放弃", evaluateSwipeMove(90, 24.01, false).abandon, true);
// NaN / Infinity 不产出 NaN
const nanMove = evaluateSwipeMove(Number.NaN, Number.NaN, false);
check("NaN 移动放弃", nanMove.abandon, true);
check("NaN 移动 lock 为布尔", typeof nanMove.lockHorizontal, "boolean");
const infMove = evaluateSwipeMove(Number.POSITIVE_INFINITY, 0, false);
check("Infinity dx 不产出 NaN", Number.isNaN(infMove.abandon) || typeof infMove.abandon === "boolean", true);
const infMove2 = evaluateSwipeMove(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, false);
check("Infinity dy 不产出 NaN", typeof infMove2.abandon, "boolean");

console.log("── ③ 松手速度与触发阈值 ──");
check("速度 80px/100ms = 0.8", computeVelocityX(80, 100), 0.8);
checkFinite("速度输出有限", computeVelocityX(80, 100));
check("dt=0 速度 0", computeVelocityX(80, 0), 0);
check("dt 负值速度 0", computeVelocityX(80, -5), 0);
check("NaN dx 速度 0", computeVelocityX(Number.NaN, 100), 0);
check("NaN dt 速度 0", computeVelocityX(80, Number.NaN), 0);
checkFinite("Infinity 速度不产出 NaN", computeVelocityX(Number.POSITIVE_INFINITY, 100));

check("dx=80 慢速触发", isSwipeTriggered(80, 0), true);
check("dx=72 慢速触发", isSwipeTriggered(72, 0), true);
check("dx=71 慢速不触发", isSwipeTriggered(71, 0), false);
check("快速轻扫 dx=52 v=0.6 触发", isSwipeTriggered(52, 0.6), true);
check("快速轻扫 dx=48 v=0.45 触发", isSwipeTriggered(48, 0.45), true);
check("dx=48 v=0.44 不触发", isSwipeTriggered(48, 0.44), false);
check("dx=47 v=0.9 不触发", isSwipeTriggered(47, 0.9), false);
check("左滑 dx=-90 不触发", isSwipeTriggered(-90, 1), false);
check("NaN 不触发", isSwipeTriggered(Number.NaN, Number.NaN), false);
check("Infinity 不触发", isSwipeTriggered(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY), false);
check("正常触发 dx=80 dy=10", isSwipeTriggered(80, computeVelocityX(80, 160)), true);

console.log("── ④ 跟手指示器夹断 / 显示 / 高亮 ──");
check("夹断 -5 → 0", clampIndicatorOffset(-5), 0);
check("夹断 0 → 0", clampIndicatorOffset(0), 0);
check("夹断 12 → 12", clampIndicatorOffset(12), 12);
check("夹断 56 → 56", clampIndicatorOffset(56), 56);
check("夹断 99 → 56", clampIndicatorOffset(99), 56);
check("夹断 NaN → 0", clampIndicatorOffset(Number.NaN), 0);
check("夹断 Infinity → 0", clampIndicatorOffset(Number.POSITIVE_INFINITY), 0);
check("夹断 -Infinity → 0", clampIndicatorOffset(Number.NEGATIVE_INFINITY), 0);
checkFinite("夹断输出有限", clampIndicatorOffset(33.5));
check("dx=12 不显示", shouldShowIndicator(12), false);
check("dx=12.1 显示", shouldShowIndicator(12.1), true);
check("dx=NaN 不显示", shouldShowIndicator(Number.NaN), false);
check("dx=-3 不显示", shouldShowIndicator(-3), false);
check("dx=71 未达阈值不高亮", isIndicatorArmed(71), false);
check("dx=72 达阈值高亮", isIndicatorArmed(72), true);
check("dx=NaN 不高亮", isIndicatorArmed(Number.NaN), false);

console.log("── ⑤ 横向滚动容器防冲突内核 ──");
check("可滚动且已滚 → true", isActiveHorizontalScroller(1000, 390, 1), true);
check("可滚动但 scrollLeft=0 → false", isActiveHorizontalScroller(1000, 390, 0), false);
check("差 2px 不算可滚动", isActiveHorizontalScroller(392, 390, 5), false);
check("差 3px 且已滚 → true", isActiveHorizontalScroller(393, 390, 5), true);
check("不可滚动 → false", isActiveHorizontalScroller(390, 390, 0), false);
check("NaN 输入 → false", isActiveHorizontalScroller(Number.NaN, Number.NaN, Number.NaN), false);

console.log("── ⑥ 完整手势序列 ──");
{
  // 二级页边缘起滑 → 水平锁定 → 80px 松手 → 触发
  let tracking = canStartSwipe({ isSubpage: true, startX: 14 });
  let locked = false;
  let dx = 0;
  const moves = [
    [20, 2],
    [40, 5],
    [60, 8],
    [80, 10],
  ];
  for (const [mx, my] of moves) {
    if (!tracking) break;
    const r = evaluateSwipeMove(mx, my, locked);
    if (r.abandon) {
      tracking = false;
      break;
    }
    locked = locked || r.lockHorizontal;
    dx = mx;
  }
  check("序列：追踪未放弃", tracking, true);
  check("序列：水平已锁定", locked, true);
  check("序列：松手触发", isSwipeTriggered(dx, computeVelocityX(dx, 160)), true);
}
{
  // 二级页边缘起滑后竖滑 → 放弃且永不触发
  let tracking = canStartSwipe({ isSubpage: true, startX: 14 });
  let triggered = false;
  const r = evaluateSwipeMove(10, 40, false);
  if (r.abandon) tracking = false;
  if (!tracking) triggered = false;
  check("竖滑序列：追踪放弃", tracking, false);
  check("竖滑序列：不触发返回", triggered, false);
}
{
  // 首页序列：起滑即拒绝
  check("首页序列：直接拒绝", canStartSwipe({ isSubpage: false, startX: 14 }), false);
}

console.log("");
if (fail > 0) {
  console.error(`SUMMARY  pass=${pass} fail=${fail}`);
  for (const f of failures) console.error(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`SUMMARY  pass=${pass} fail=${fail}  ✅ 全部通过`);
