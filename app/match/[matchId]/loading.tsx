/**
 * 比赛详情页的即时过渡骨架（App Router 的 `loading.tsx`）。
 *
 * 背景（Round 29/30 实测）：详情页 SSR 在集锦匹配 / 上游慢请求时会等 5–6 秒，
 * 之前 `app/match/[matchId]/` 下没有 loading.tsx，点击后画面完全静止，
 * 用户会误以为没点中而反复点击。本文件让路由切换后的第一帧就渲染骨架。
 *
 * 结构与 `[[...tab]]/page.tsx` 的真实布局逐段对齐（避免加载完跳版）：
 *   mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5
 *   └ .fm-glass
 *      ├ 对阵卡：面包屑 / 两队徽章+队名 / 中间比分（内边距、徽章 54→68、比分列 92→160 全同真实）
 *      ├ TabsBar：6 个 tab（赛况/阵容/数据/积分榜/交锋/文字直播），max-w-[1000px]、sticky top-56 同真实
 *      └ 主栏：事件流（max-w-[1040px] 居中）+ 数据卡 + 关于比赛卡，border-t 分隔同真实 section
 *   └ 页脚一行（px-4 py-5 fs-14 同真实）
 *
 * 视觉：全部使用现有冷雾令牌（--fm-card / --fm-line / --fm-skeleton / --fm-skeleton-shine）
 * 与 `.fm-skeleton`（shimmer 与 prefers-reduced-motion 关闭动画已在 globals.css 处理），
 * 不写死任何颜色，浅/深色自动适配；宽度全部走 flex/百分比/与真实相同的 max-w，
 * 1440 桌面与 390×844 手机均不会产生横向溢出。
 */
const TAB_SLOT_WIDTHS = [28, 28, 28, 42, 28, 56] as const;

/** 事件流行：左侧/右侧名字条宽度，交替长短更像真实时间轴。 */
const TIMELINE_ROWS = [
  { home: 96, away: 64 },
  { home: 64, away: 96 },
  { home: 82, away: 72 },
  { home: 72, away: 82 },
] as const;

/** 数据卡里的对比条。 */
const STAT_ROWS = [
  { label: 92, value: 58 },
  { label: 76, value: 44 },
  { label: 104, value: 66 },
  { label: 84, value: 52 },
] as const;

const INFO_TILES = [1, 2, 3, 4] as const;

export default function MatchDetailLoading() {
  return (
    <div
      className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5"
      aria-busy="true"
      aria-label="比赛数据加载中"
      data-p8="match-loading"
    >
      <span className="sr-only" role="status">
        比赛数据加载中…
      </span>

      <div className="fm-glass overflow-clip md:rounded-[10px]">
        {/* ① 顶部对阵卡：与 MatchHeaderCard 同结构、同内边距 */}
        <div style={{ borderBottom: "1px solid var(--fm-line)", background: "var(--fm-card)" }}>
          {/* 面包屑（移动端靠左、lg 居中，同真实卡片） */}
          <div className="flex items-center justify-start gap-1.5 px-4 pt-3.5 lg:justify-center lg:pt-4">
            <span className="fm-skeleton my-[4px] h-[14px] w-[104px]" />
            <span className="fm-skeleton my-[4px] h-[14px] w-[44px]" />
          </div>

          {/* 两队徽章 + 队名 + 中间比分（列宽 92 → 160 与真实一致） */}
          <div className="flex items-start gap-2 px-4 pb-3 pt-2.5 lg:gap-8 lg:px-8 lg:pb-4 lg:pt-3">
            <TeamSkeleton />
            <div className="flex w-[92px] shrink-0 flex-col items-center gap-1 pt-1 lg:w-[160px] lg:gap-2">
              <span className="fm-skeleton h-[23px] w-[56px]" />
              <span className="fm-skeleton h-[17px] w-[64px]" />
              <span className="fm-skeleton h-[17px] w-[44px]" />
            </div>
            <TeamSkeleton />
          </div>

          {/* 「在哪看」转播行：真实页面首帧也是这条 18px 胶囊骨架，高度对齐不跳 */}
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 px-4 pb-3 lg:px-8">
            <span
              className="fm-skeleton h-[22px] w-[46px]"
              style={{ borderRadius: "9999px" }}
            />
            <span
              className="fm-skeleton h-[28px] w-[88px]"
              style={{ borderRadius: "9999px" }}
            />
            <span
              className="fm-skeleton h-[26px] w-[86px]"
              style={{ borderRadius: "9999px" }}
            />
          </div>
        </div>

        {/* ② 二级标签栏：6 个占位胶囊，px/py/sticky/max-w 全同 TabsBar */}
        <div
          className="fm-glass-bar sticky z-30 border-b"
          style={{ top: 56, borderColor: "var(--fm-line)" }}
        >
          <div className="relative mx-auto max-w-[1000px]">
            <div className="fm-no-scrollbar mx-auto flex max-w-[1000px] overflow-x-auto px-1 lg:overflow-x-visible lg:px-0">
              {TAB_SLOT_WIDTHS.map((width) => (
                <div key={width} className="shrink-0 px-2.5 py-3 lg:px-4">
                  <span className="fm-skeleton block h-[17px]" style={{ width }} />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ③ 主栏内容骨架：与真实页面的 section 分隔方式一致（border-t） */}
        <div className="fm-fade">
          {/* 事件流：真实 EventTimeline 是 mx-auto max-w-[1040px]，这里同宽 */}
          <div className="mx-auto w-full max-w-[1040px] pb-3">
            <div
              className="flex items-center justify-between border-b px-4 py-2.5"
              style={{ borderColor: "var(--fm-line)" }}
            >
              <span className="fm-skeleton h-[18px] w-[76px]" />
              <span className="fm-skeleton h-[18px] w-[76px]" />
            </div>
            {TIMELINE_ROWS.map((row) => (
              <div
                key={`${row.home}-${row.away}`}
                className="flex items-center justify-between gap-3 px-4 py-2.5"
              >
                <span
                  className="fm-skeleton h-[16px] w-[38%] max-w-[180px]"
                  style={{ width: `${row.home}px` }}
                />
                <span className="fm-skeleton h-[14px] w-[32px]" />
                <span
                  className="fm-skeleton h-[16px] w-[38%] max-w-[180px]"
                  style={{ width: `${row.away}px` }}
                />
              </div>
            ))}
          </div>

          {/* 数据卡：标题行 + 4 条左右对比条 */}
          <section className="border-t px-3 py-3" style={{ borderColor: "var(--fm-line)" }}>
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <span className="fm-skeleton h-[18px] w-[88px]" />
              <span className="fm-skeleton h-[18px] w-[56px]" />
            </div>
            <div className="flex flex-col gap-2.5 px-1">
              {STAT_ROWS.map((row) => (
                <div key={row.label} className="flex items-center gap-2">
                  <span
                    className="fm-skeleton h-[14px] shrink-0"
                    style={{ width: `${row.label}px` }}
                  />
                  <span
                    className="fm-skeleton h-[8px] flex-1"
                    style={{ borderRadius: "9999px" }}
                  />
                  <span
                    className="fm-skeleton h-[14px] shrink-0"
                    style={{ width: "36px" }}
                  />
                </div>
              ))}
            </div>
          </section>

          {/* 关于比赛：真实 AboutMatch 用 sm:grid-cols-2 的小卡片，这里同布局占位 */}
          <section className="border-t px-3 py-3" style={{ borderColor: "var(--fm-line)" }}>
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <span className="fm-skeleton h-[18px] w-[72px]" />
              <span className="fm-skeleton h-[18px] w-[44px]" />
            </div>
            <div className="grid grid-cols-1 gap-1.5 px-1 sm:grid-cols-2">
              {INFO_TILES.map((tile) => (
                <div key={tile} className="flex items-center gap-2.5">
                  <span
                    className="fm-skeleton h-[34px] w-[34px] shrink-0"
                    style={{ borderRadius: "9999px" }}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="fm-skeleton h-[14px] w-[42%] max-w-[120px]" />
                    <span className="fm-skeleton h-[14px] w-[64%] max-w-[200px]" />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* 页脚：真实页面固定一行 px-4 py-5 fs-14，占位保持同高 */}
      <p className="px-4 py-5 text-center fs-14">
        <span className="fm-skeleton inline-block h-[14px] w-[240px] align-middle" />
      </p>
    </div>
  );
}

/** 单侧球队骨架：徽章 54（lg 68）+ 一行队名，与 MatchHeaderCard 的 TeamBlock 同尺寸。 */
function TeamSkeleton() {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2 py-1">
      {/* 徽章外框高度与真实队徽容器一致（54 → lg 72，圆仍为 54/68），决定对阵行高度 */}
      <span className="flex h-[54px] w-[54px] items-center justify-center lg:h-[72px] lg:w-[72px]">
        <span
          className="fm-skeleton h-[54px] w-[54px] lg:h-[68px] lg:w-[68px]"
          style={{ borderRadius: "9999px" }}
        />
      </span>
      {/* 队名：移动端真实长队名常折两行（实测 50px），桌面端一行（23px） */}
      <span className="flex w-full flex-col items-center gap-[6px]">
        <span className="fm-skeleton h-[22px] w-[72%] max-w-[136px] lg:h-[23px]" />
        <span className="fm-skeleton h-[22px] w-[72%] max-w-[136px] lg:hidden" />
      </span>
    </div>
  );
}
