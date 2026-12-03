/**
 * 球员页的即时过渡骨架（App Router 的 `loading.tsx`）。
 *
 * 背景（Round 35）：`app/players/[id]/` 下没有 loading.tsx，而球员页要拉
 * `data/playerData`（165KB+，含生涯/转会），冷启动 1–2s 期间画面完全静止。
 *
 * 结构按 `[[...tab]]/page.tsx` 的真实**三段式**逐段对齐（Round 35-B 审计修正）：
 *   ① <section class="fm-glass overflow-clip md:rounded-t-[10px] md:rounded-b-[10px]">
 *        hero：68px 头像 + 球员名(fs-20) + 队徽/球队·位置(fs-14) + 「对比」胶囊
 *        属性：`grid grid-cols-2 gap-x-4 border-t px-4 py-1.5`，
 *              每格 `grid-cols-[60px_1fr] py-[5px]`（label 60 固定）
 *   ② <PlayerTabs>：**独立 sticky**，`max-w-[520px]` 居中、4 个 flex-1 py-3、下划线 25%
 *   ③ 内容卡：`md:rounded-b-[10px] md:border md:border-t-0`，
 *        OverviewPanel = SectionTitle + 关键数据 4 列网格（8 格）+ 位置分布 + 近期比赛
 *
 * 初版骨架把三段塞进一张卡、内容画成两栏属性卡/简介卡 —— 加载完会整页跳版，
 * 这里按真实结构重写。视觉只用 `.fm-skeleton` 与冷雾令牌，浅/深色自动适配；
 * 宽度走 flex/百分比，1440 与 390×844 均无横向溢出。
 */
import { TabBarSkeleton } from "@/components/skeletons/TabBarSkeleton";

/** hero 下属性网格：8 格（2 列 × 4 行，label 60 + value）。 */
const ATTRIBUTE_ROWS = [
  { label: 52, value: 44 },
  { label: 52, value: 36 },
  { label: 52, value: 48 },
  { label: 52, value: 40 },
  { label: 52, value: 34 },
  { label: 52, value: 46 },
  { label: 52, value: 38 },
  { label: 52, value: 42 },
] as const;

/** 关键数据 4 列网格里的 8 个格子（每格：大数字 + 小标签）。 */
const KEY_STATS = [36, 28, 42, 32, 30, 38, 26, 40] as const;

function SectionTitleSkeleton({ width }: { width: number }) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-3">
      <span className="fm-skeleton block h-[14px]" style={{ width }} />
    </div>
  );
}

export default function PlayerPageLoading() {
  return (
    <div
      className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5"
      aria-busy="true"
      aria-label="球员数据加载中"
      data-p8="player-loading"
    >
      <span className="sr-only" role="status">
        球员数据加载中…
      </span>

      {/* ① hero + 属性卡（与真实 section 同圆角/溢出裁剪） */}
      <section
        className="fm-glass overflow-clip md:rounded-t-[10px] md:rounded-b-[10px]"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        <div className="flex items-center gap-3.5 px-4 py-4">
          <span
            className="fm-skeleton h-[68px] w-[68px] shrink-0"
            style={{ borderRadius: 9999 }}
          />
          <div className="min-w-0 flex-1">
            <span className="fm-skeleton block h-[20px] w-[148px]" />
            <div className="mt-1 flex items-center gap-1.5">
              <span
                className="fm-skeleton h-[15px] w-[15px] shrink-0"
                style={{ borderRadius: 9999 }}
              />
              <span className="fm-skeleton h-[13px] w-[112px]" />
              <span className="fm-skeleton h-[13px] w-[44px]" />
            </div>
          </div>
          <span
            className="fm-skeleton h-[26px] w-[64px] shrink-0"
            style={{ borderRadius: 9999 }}
          />
        </div>

        {/* 属性：两列网格，label 60 固定宽 + 数值 */}
        <div
          className="grid grid-cols-2 gap-x-4 border-t px-4 py-1.5"
          style={{ borderColor: "var(--fm-line)" }}
        >
          {ATTRIBUTE_ROWS.map((row, index) => (
            <div
              key={index}
              className="grid grid-cols-[60px_1fr] items-baseline gap-1.5 py-[5px]"
              style={{ borderBottom: "1px solid var(--fm-line-soft)" }}
            >
              <span className="fm-skeleton h-[12px]" style={{ width: row.label }} />
              <span className="fm-skeleton h-[12px]" style={{ width: row.value }} />
            </div>
          ))}
        </div>
      </section>

      {/* ② 独立 sticky 的球员 tab 栏（max-w-520 居中、4 等分、下划线 25%） */}
      <TabBarSkeleton widths={[]} variant="player" />

      {/* ③ 内容卡：OverviewPanel（单列 Stack） */}
      <div
        className="md:rounded-b-[10px] md:border md:border-t-0"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        <SectionTitleSkeleton width={64} />
        <div className="grid grid-cols-4 gap-y-2.5 px-4 pb-3 pt-0.5">
          {KEY_STATS.map((width, index) => (
            <div key={index} className="flex flex-col items-center gap-[5px]">
              <span className="fm-skeleton block h-[20px]" style={{ width: width + 14 }} />
              <span className="fm-skeleton block h-[11px]" style={{ width }} />
            </div>
          ))}
        </div>

        <SectionTitleSkeleton width={64} />
        <div className="flex flex-col gap-[7px] px-4 pb-3 pt-1">
          <span className="fm-skeleton block h-[12px] w-[78%]" />
          <span className="fm-skeleton block h-[12px] w-[62%]" />
        </div>

        <SectionTitleSkeleton width={64} />
        <div className="px-3 pb-3">
          <div
            className="overflow-hidden rounded-[8px] border"
            style={{ borderColor: "var(--fm-line)" }}
          >
            {[0, 1, 2, 3, 4].map((index) => (
              <div
                key={index}
                className="flex h-8 items-center gap-2 border-b px-2.5 last:border-0"
                style={{ borderColor: "var(--fm-line-soft)" }}
              >
                <span className="fm-skeleton h-[12px] w-[72px] shrink-0" />
                <span className="fm-skeleton h-[12px] flex-1" style={{ maxWidth: 96 }} />
                <span className="fm-skeleton ml-auto h-[12px] w-[36px]" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
