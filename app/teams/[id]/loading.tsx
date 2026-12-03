/**
 * 球队页的即时过渡骨架（App Router 的 `loading.tsx`）。
 *
 * 背景（Round 35 实测）：`/teams/8455/overview` 冷启动 TTFB 曾达 5.26s，而
 * `app/teams/[id]/` 下没有 loading.tsx，点击队徽/队名后画面完全静止，用户会
 * 以为没点中而反复点击。本文件让路由切换后的第一帧就渲染骨架。
 *
 * 结构与 `[[...tab]]/page.tsx` 逐段对齐（Round 35-B 审计修正版）：
 *   mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5
 *   └ .fm-glass overflow-clip md:rounded-[10px]
 *      ├ 页头：48px 队徽 + 队名/国家·联赛 + 近况胶囊（18px×5，gap-1）+ 关注星标
 *      ├ TabBarSkeleton（复用真实 TabsBar 几何：内层 max-w-1000、px-2.5 py-3、17px 文字）
 *      └ overview 两栏：主栏（新闻摘要 + 接下来的比赛 6 场 + 赛程难度 + 近期战绩 5 场）
 *                      + 右栏（队内射手 / 评分最高；sticky top-110）
 *
 * 关键对齐点（审计实测）：
 *   - 分区标题 `Head` = `mt-1 border-b px-4 pb-1.5 pt-3`（≈45px 高，全宽下边线）；
 *   - 赛程行是**裸行** `flex items-center gap-2 px-4 py-[7px]`（≈36px，无卡片边框），
 *     不要包成圆角卡片，否则加载完高度/边线都会变；
 *   - 行数按真实数据：接下来的比赛 6 行、近期战绩 5 行。
 *
 * 视觉只用冷雾令牌与 `.fm-skeleton`，浅/深色自动适配；宽度走 flex/百分比，
 * 1440 与 390×844 均无横向溢出。
 */
import { TabBarSkeleton } from "@/components/skeletons/TabBarSkeleton";

const TAB_WIDTHS = [28, 28, 28, 28, 28] as const;

/** 赛程行：日期列 62px + 两队名 + 中间比分，宽度交替更接近真实。 */
const FIXTURE_ROWS = [
  { home: 86, away: 74, score: 36 },
  { home: 72, away: 92, score: 48 },
  { home: 96, away: 68, score: 36 },
  { home: 78, away: 84, score: 54 },
  { home: 90, away: 76, score: 36 },
  { home: 68, away: 88, score: 42 },
] as const;

function HeadSkeleton({ width }: { width: number }) {
  return (
    <div
      className="mt-1 border-b px-4 pb-1.5 pt-3"
      style={{ borderColor: "var(--fm-line)" }}
    >
      <span className="fm-skeleton block h-[14px]" style={{ width }} />
    </div>
  );
}

/** 一条赛程行（裸行，与 TeamFixtures 一致：px-4 py-[7px]、无边框）。 */
function FixtureRow({
  home,
  away,
  score,
}: {
  home: number;
  away: number;
  score: number;
}) {
  return (
    <div className="flex items-center gap-2 px-4 py-[7px]">
      <span className="fm-skeleton h-[12px] w-[62px] shrink-0" />
      <span className="fm-skeleton h-[12px] shrink-0" style={{ width: home }} />
      <span className="fm-skeleton ml-auto h-[18px] shrink-0" style={{ width: score, borderRadius: 4 }} />
      <span className="fm-skeleton h-[12px] shrink-0" style={{ width: away }} />
    </div>
  );
}

function RightRailCard({ rows }: { rows: number }) {
  return (
    <div className="px-4 pb-1 pt-0.5">
      <div
        className="overflow-hidden rounded-[8px] border"
        style={{ borderColor: "var(--fm-line)" }}
      >
        {Array.from({ length: rows }, (_, index) => (
          <div
            key={index}
            className="flex h-[32px] items-center gap-2 border-b px-2.5 last:border-0"
            style={{ borderColor: "var(--fm-line-soft)" }}
          >
            <span
              className="fm-skeleton h-[20px] w-[20px] shrink-0"
              style={{ borderRadius: 9999 }}
            />
            <span className="fm-skeleton h-[12px] flex-1" style={{ maxWidth: 96 }} />
            <span className="fm-skeleton ml-auto h-[12px] w-[36px]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TeamPageLoading() {
  return (
    <div
      className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5"
      aria-busy="true"
      aria-label="球队数据加载中"
      data-p8="team-loading"
    >
      <span className="sr-only" role="status">
        球队数据加载中…
      </span>

      <div className="fm-glass overflow-clip md:rounded-[10px]">
        {/* ① 页头：与真实页头同内边距（px-4 py-3.5，队徽 48px，高约 76px） */}
        <div className="flex items-center gap-3 px-4 py-3.5">
          <span className="fm-skeleton h-12 w-12 shrink-0" style={{ borderRadius: 8 }} />
          <div className="min-w-0 flex-1">
            <span className="fm-skeleton block h-[16px] w-[132px]" />
            <span className="fm-skeleton mt-[6px] block h-[13px] w-[168px]" />
          </div>
          {/* 近况胶囊：真实是 5 枚 18px、gap-1 */}
          <div className="flex shrink-0 items-center gap-1">
            {[1, 2, 3, 4, 5].map((key) => (
              <span
                key={key}
                className="fm-skeleton h-[18px] w-[18px]"
                style={{ borderRadius: 4 }}
              />
            ))}
          </div>
          <span className="fm-skeleton h-[19px] w-[19px] shrink-0" style={{ borderRadius: 9999 }} />
        </div>

        {/* ② TabBar（真实几何：内层 max-w-1000 居中、px-2.5 py-3、17px 文字） */}
        <TabBarSkeleton widths={[...TAB_WIDTHS]} />

        {/* ③ overview 两栏（1fr + clamp(360px,26%,430px)，间距 16） */}
        <div className="pb-2 lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(360px,26%,430px)] lg:items-start lg:gap-4 lg:px-3">
          <div className="min-w-0">
            {/* 新闻摘要：与 NewsSummary 同 px-4 pt-3 */}
            <div className="px-4 pt-3">
              <div className="flex flex-col gap-[7px]">
                <span className="fm-skeleton block h-[12px] w-[92%]" />
                <span className="fm-skeleton block h-[12px] w-[84%]" />
                <span className="fm-skeleton block h-[12px] w-[64%]" />
              </div>
            </div>

            {/* 接下来的比赛：Head + 6 行裸行 */}
            <HeadSkeleton width={88} />
            <div className="py-0.5">
              {FIXTURE_ROWS.map((row, index) => (
                <FixtureRow key={index} home={row.home} away={row.away} score={row.score} />
              ))}
            </div>

            {/* 赛程难度：居中三行小条 */}
            <HeadSkeleton width={72} />
            <div className="flex flex-col items-center gap-[6px] px-4 py-3">
              <span className="fm-skeleton block h-[12px] w-[86px]" />
              <span className="fm-skeleton block h-[12px] w-[148px]" />
              <span className="fm-skeleton block h-[12px] w-[64px]" />
            </div>

            {/* 近期战绩：Head + 5 行裸行 */}
            <HeadSkeleton width={72} />
            <div className="py-0.5">
              {FIXTURE_ROWS.slice(0, 5).map((row, index) => (
                <FixtureRow key={index} home={row.home} away={row.away} score={row.score} />
              ))}
            </div>
          </div>

          {/* 右栏：队内射手 / 评分最高（真实 sticky top-110，首屏下方） */}
          <div className="mt-4 min-w-0 lg:col-start-2 lg:row-start-1 lg:mt-0 lg:sticky lg:top-[110px]">
            <HeadSkeleton width={64} />
            <RightRailCard rows={4} />
            <HeadSkeleton width={64} />
            <RightRailCard rows={3} />
          </div>
        </div>
      </div>
    </div>
  );
}
