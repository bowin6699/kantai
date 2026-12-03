/**
 * 页面级 TabsBar 的骨架（Round 35）。
 *
 * 为什么要单独抽：teams / leagues / players 三个 `loading.tsx` 都要画 tab 栏，
 * 而真实 `components/match/TabsBar.tsx` 的几何很容易画错 —— 它是
 * `fm-glass-bar sticky z-30 border-b` + 内层 `max-w-[1000px]` 居中，
 * tab 是 `px-2.5 py-3 lg:px-4`、文字 14px、下划线 2.5px。
 * 之前的骨架写成「满宽 flex gap-5 px-4」→ 加载完 tab 从 x=16 跳到 x≈164，
 * 整个下方内容跟着横跳。这里与真实结构逐层对齐，只把文字换成 `.fm-skeleton`。
 *
 * 球员页的 tab 是另一套（`components/player/PlayerTabs.tsx`）：
 * `max-w-[520px]` 居中、4 个 `flex-1 py-3`、下划线宽 25%。用 `variant="player"`。
 */

const PAGE_PADDING = "px-2.5 py-3 lg:px-4";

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
        className="sticky z-30 border-b md:border-x"
        style={{
          top: stickyTop,
          background: "var(--fm-card)",
          borderColor: "var(--fm-line)",
        }}
      >
        <div className="relative mx-auto flex max-w-[520px]">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className="flex flex-1 justify-center py-3">
              <span className="fm-skeleton block h-[17px] w-[24px]" />
            </span>
          ))}
          <span
            className="pointer-events-none absolute bottom-0 h-[2.5px] rounded-full"
            style={{ background: "var(--fm-line)", width: "25%", left: 0 }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="fm-glass-bar sticky z-30 border-b"
      style={{ top: stickyTop, borderColor: "var(--fm-line)" }}
    >
      <div className="relative mx-auto max-w-[1000px]">
        <div className="fm-no-scrollbar mx-auto flex max-w-[1000px] overflow-x-auto px-1 lg:overflow-x-visible lg:px-0">
          {widths.map((width, index) => (
            <span key={index} className={`flex shrink-0 items-center ${PAGE_PADDING}`}>
              <span className="fm-skeleton block h-[17px]" style={{ width }} />
            </span>
          ))}
        </div>
        <span
          className="pointer-events-none absolute bottom-0 h-[2.5px] rounded-full"
          style={{ background: "var(--fm-line)", left: 0, width: widths[0] ?? 28 }}
        />
      </div>
    </div>
  );
}
