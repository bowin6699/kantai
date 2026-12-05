/**
 * 页面级 TabsBar 的骨架（Round 35）。
 *
 * 为什么要单独抽：teams / leagues / players 三个 `loading.tsx` 都要画 tab 栏，
 * 而真实 `components/match/TabsBar.tsx` 的几何很容易画错 —— 它是
 * `fm-glass-bar sticky z-30 border-b` + 内层 `max-w-[1000px]` 居中，
 * tab 是 `min-h-hit px-3 py-3 max-[360px]:px-2 lg:px-4`（44px 高）、文字 14px、下划线 2px。
 * 之前的骨架写成「满宽 flex gap-5 px-4」→ 加载完 tab 从 x=16 跳到 x≈164，
 * 整个下方内容跟着横跳。这里与真实结构逐层对齐，只把文字换成 `.fm-skeleton`。
 *
 * 球员页的 tab 是另一套（`components/player/PlayerTabs.tsx`）：
 * `max-w-[520px]` 居中、4 个 `min-h-row flex-1`（44px）、下划线宽 25%。用 `variant="player"`。
 *
 * 真实 tab 栏改几何时，这里要同步改（match-detail / player-pages 会通知 ui-shell）。
 */

const PAGE_TAB = "flex min-h-hit shrink-0 items-center px-3 py-3 max-[360px]:px-2 lg:px-4";

export function TabBarSkeleton({
  widths,
  stickyTop = 56,
  variant = "page",
}: {
  /** 每个 tab 的骨架文字宽度（page 变体用；player 变体 4 等分忽略此项） */
  widths: number[];
  stickyTop?: number;
  variant?: "page" | "player";
}) {
  if (variant === "player") {
    return (
      <div
        aria-hidden="true"
        className="sticky z-30 border-b border-line bg-card md:border-x"
        style={{ top: stickyTop }}
      >
        <div className="relative mx-auto flex max-w-[520px]">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className="flex min-h-row flex-1 items-center justify-center">
              <span className="fm-skeleton block h-4 w-6" />
            </span>
          ))}
          <span
            className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-1/4 rounded-full bg-line"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="fm-glass-bar sticky z-30 border-b border-line"
      style={{ top: stickyTop }}
    >
      <div className="relative mx-auto max-w-[1000px]">
        <div className="fm-no-scrollbar mx-auto flex max-w-[1000px] overflow-x-auto px-1 lg:overflow-x-visible lg:px-0">
          {widths.map((width, index) => (
            <span key={index} className={PAGE_TAB}>
              <span className="fm-skeleton block h-4" style={{ width }} />
            </span>
          ))}
        </div>
        <span
          className="pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-line"
          style={{ width: widths[0] ?? 28 }}
        />
      </div>
    </div>
  );
}
