/**
 * 日期条（DateStrip）显示窗口的纯计算逻辑（无 React / DOM 依赖，便于单测）。
 *
 * 背景（Round 45 bug）：旧实现把 10 天窗口写死为「今天-3 ~ 今天+6」，与选中日期无关。
 * 点箭头把选中日期翻到窗口之外后，选中格子不再渲染，看起来像「日期消失」；
 * 组件内现有的 scrollIntoView/scrollTo 定位也因找不到目标元素而失效。
 *
 * 边界合约（窗口恒为 10 天）：
 *  1) 选中日期 `date` 在默认窗口 [today-3, today+6] 内 → 窗口保持默认锚定（行为与旧版完全一致）；
 *  2) `date` 超出默认窗口 → 以 `date` 为锚点平移为 [date-3, date+6]，选中日期固定落在窗口
 *     第 4 格（与默认窗口中「今天」的相对位置一致），保证任何情况下选中格子都可见并高亮；
 *  3) 窗口恒为连续 10 天、无空洞。首次越界时：向右 7 天、向左 4 天（让选中日期恰好落到第 4 格）；
 *     此后每点一次箭头窗口随选中日期平移 1 天（选中日期始终停留在第 4 格，视觉上是条带在滑动）；
 *  4) 「今天/昨天/明天」标签只按真实日历日期比较，由 DateStrip 渲染层计算，不参与窗口计算，
 *     因此窗口平移不会影响这三个特殊标签的判断逻辑；
 *  5) 纯函数、无内部状态：窗口只由 (today, date) 决定，连续快速点击箭头不会产生状态漂移、
 *     重复渲染或空白格子。
 */

/** 默认窗口里选中日期之前的完整天数（今天-3）。 */
export const DATE_STRIP_WINDOW_BEFORE = 3;
/** 默认窗口里选中日期之后的天数（今天+6）。 */
export const DATE_STRIP_WINDOW_AFTER = 6;
/** 窗口大小：10 天。 */
export const DATE_STRIP_WINDOW_SIZE =
  DATE_STRIP_WINDOW_BEFORE + DATE_STRIP_WINDOW_AFTER + 1;

const YMD_RE = /^\d{8}$/;

/** `yyyymmdd` + n 天 → `yyyymmdd`（跨月/跨年由 Date 归一化处理）。 */
function addDays(ymd: string, n: number): string {
  const dt = new Date(
    Number(ymd.slice(0, 4)),
    Number(ymd.slice(4, 6)) - 1,
    Number(ymd.slice(6, 8)) + n,
  );
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}${mm}${dd}`;
}

/** 从 start 起连续 10 天。 */
function toWindow(start: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < DATE_STRIP_WINDOW_SIZE; i++) out.push(addDays(start, i));
  return out;
}

/** 默认窗口（锚定今天；`today` 非法时返回空数组）。生产渲染不用它，仅供单测做默认窗断言。 */
export function defaultDateStripWindow(today: string): string[] {
  if (!YMD_RE.test(today)) return [];
  return toWindow(addDays(today, -DATE_STRIP_WINDOW_BEFORE));
}

/**
 * 计算日期条当前应显示的 10 天窗口。
 *
 * @param today 真实今天（`yyyymmdd`，由服务端/客户端统一 `ymd(new Date())` 生成）
 * @param date  当前选中的日期（`yyyymmdd`）
 */
export function computeDateStripWindow(today: string, date: string): string[] {
  if (!YMD_RE.test(today)) return [];
  const defaultStart = addDays(today, -DATE_STRIP_WINDOW_BEFORE);
  const defaultEnd = addDays(today, DATE_STRIP_WINDOW_AFTER);
  if (!YMD_RE.test(date)) return toWindow(defaultStart);

  const start =
    date >= defaultStart && date <= defaultEnd
      ? defaultStart
      : addDays(date, -DATE_STRIP_WINDOW_BEFORE);
  return toWindow(start);
}

/** `yyyymmdd` 的日号。渲染层直接取 `dt.getDate()`；本函数仅供单测使用。 */
export function dayOfMonth(ymd: string): number {
  return Number(ymd.slice(6, 8));
}
