/**
 * Telegram Mini App 左边缘右滑返回手势 —— 纯函数层（Round 39）
 *
 * 设计目标：把「起滑判定 / 方向锁 / 触发判定 / 跟手进度」全部抽成无 DOM、
 * 无 React、无副作用的纯函数，方便在 Node 下穷举正反例单测；DOM 事件绑定
 * 与视觉反馈只留在 `components/layout/TelegramMiniAppBridge.tsx` 的 effect 里。
 *
 * 约束（与 Round 39 需求一致）：
 * 1. 仅二级页（pathname !== "/"）且触点落在屏幕最左侧 32px 内才允许追踪；
 * 2. 多指触摸、左滑、竖向/斜向滑动立即放弃，交还页面正常滚动；
 * 3. 松手时：dx >= 72，或 dx >= 48 且速度 >= 0.45 px/ms 才触发返回；
 * 4. 跟手指示器位移夹断到 0~56px，非有限输入一律不产出 NaN。
 */

/** 起滑边缘宽度：触点起始 x 必须 <= 32px（屏幕最左侧）。 */
export const EDGE_START_MAX_X = 32;

/** 方向锁：纵向位移超过 24px 且尚未锁定水平右滑时放弃本次手势。 */
export const DIRECTION_ABANDON_DY = 24;

/** 方向锁比例：dx 必须大于 |dy| * 1.8 才可能锁定水平右滑（防斜滑误触）。 */
export const DIRECTION_RATIO = 1.8;

/** 触发阈值：松手时 dx >= 72px 判定返回。 */
export const TRIGGER_DISTANCE = 72;

/** 快速轻扫：dx >= 48px 且速度 >= 0.45 px/ms 判定返回。 */
export const FAST_TRIGGER_DISTANCE = 48;
export const FAST_TRIGGER_VELOCITY = 0.45;

/** 跟手指示器位移上限（px），保证零横向溢出。 */
export const INDICATOR_MAX_OFFSET = 56;

/** 跟手指示器出现的最小位移（dx > 12px 才渲染）。 */
export const INDICATOR_MIN_DX = 12;

export type SwipeStartInput = {
  /** 是否二级子页（pathname !== "/"）；首页根节点必须为 false。 */
  isSubpage: boolean;
  /** touchstart 触点 clientX。 */
  startX: number;
  /** 同时按下的手指数，默认 1；> 1 视为多指，拒绝。 */
  pointerCount?: number;
};

/**
 * 起滑门槛：仅「二级页 + 单指 + startX 落在最左 32px 边缘内」才激活追踪。
 * 非有限坐标（NaN/Infinity）一律拒绝，避免后续计算污染。
 */
export function canStartSwipe(input: SwipeStartInput): boolean {
  if (!input || input.isSubpage !== true) return false;
  const count = input.pointerCount ?? 1;
  if (!Number.isFinite(count) || count > 1) return false;
  const { startX } = input;
  if (!Number.isFinite(startX)) return false;
  return startX >= 0 && startX <= EDGE_START_MAX_X;
}

export type SwipeMoveResult = {
  /** 立即放弃本次手势追踪（交还页面正常滚动）。 */
  abandon: boolean;
  /** 是否已锁定水平右滑（锁定后允许 preventDefault 阻止页面滚动）。 */
  lockHorizontal: boolean;
};

/**
 * 方向锁判定（每次 touchmove 调用一次）：
 * - dx <= 0（左滑/原地/NaN 归零）→ 放弃；
 * - 未锁定且 |dy| > 24 → 放弃（防竖滑误触）；
 * - dx <= |dy| * 1.8 → 放弃（防斜滑误触）；
 * - 通过即锁定水平右滑。
 */
export function evaluateSwipeMove(
  dx: number,
  dy: number,
  horizontalLocked: boolean
): SwipeMoveResult {
  const x = Number.isFinite(dx) ? dx : 0;
  const y = Number.isFinite(dy) ? dy : 0;
  const locked = horizontalLocked === true;
  if (x <= 0) return { abandon: true, lockHorizontal: false };
  if (!locked && Math.abs(y) > DIRECTION_ABANDON_DY) {
    return { abandon: true, lockHorizontal: false };
  }
  if (x <= Math.abs(y) * DIRECTION_RATIO) {
    return { abandon: true, lockHorizontal: false };
  }
  return { abandon: false, lockHorizontal: true };
}

/**
 * 松手速度（px/ms）：dx 与触摸时长计算，dt <= 0 或非有限输入一律 0。
 */
export function computeVelocityX(dx: number, dtMs: number): number {
  const x = Number.isFinite(dx) ? dx : 0;
  const dt = Number.isFinite(dtMs) ? dtMs : 0;
  if (dt <= 0) return 0;
  const v = x / dt;
  return Number.isFinite(v) ? v : 0;
}

/**
 * 触发判定：锁定右滑后，dx >= 72 或（dx >= 48 且 velocityX >= 0.45）才返回。
 * 左滑/非有限输入一律不触发。
 */
export function isSwipeTriggered(dx: number, velocityX: number): boolean {
  const x = Number.isFinite(dx) ? dx : 0;
  const v = Number.isFinite(velocityX) ? velocityX : 0;
  if (x <= 0) return false;
  if (x >= TRIGGER_DISTANCE) return true;
  return x >= FAST_TRIGGER_DISTANCE && v >= FAST_TRIGGER_VELOCITY;
}

/**
 * 跟手指示器位移：夹断到 0 ~ 56px，NaN/Infinity/负值统一归 0。
 */
export function clampIndicatorOffset(dx: number): number {
  if (!Number.isFinite(dx)) return 0;
  if (dx <= 0) return 0;
  return Math.min(dx, INDICATOR_MAX_OFFSET);
}

/** 是否显示跟手指示器：dx 有限且 > 12px。 */
export function shouldShowIndicator(dx: number): boolean {
  return Number.isFinite(dx) && dx > INDICATOR_MIN_DX;
}

/** 指示器是否已达触发阈值（高亮提示「松手返回」；快速轻扫仅在松手时判定）。 */
export function isIndicatorArmed(dx: number): boolean {
  return Number.isFinite(dx) && dx >= TRIGGER_DISTANCE;
}

/**
 * 横向滚动容器防冲突（DOM 判定，见 TelegramMiniAppBridge）的纯函数内核：
 * scrollWidth > clientWidth + 2 且 scrollLeft > 0 视为「正在使用中的横向滚动容器」。
 * 传入三个数值，返回布尔，便于单测覆盖边界。
 */
export function isActiveHorizontalScroller(
  scrollWidth: number,
  clientWidth: number,
  scrollLeft: number
): boolean {
  const sw = Number.isFinite(scrollWidth) ? scrollWidth : 0;
  const cw = Number.isFinite(clientWidth) ? clientWidth : 0;
  const sl = Number.isFinite(scrollLeft) ? scrollLeft : 0;
  return sw > cw + 2 && sl > 0;
}
