/**
 * 联赛页的即时过渡骨架（App Router 的 `loading.tsx`）。
 *
 * 背景（Round 35）：`app/leagues/[id]/` 下没有 loading.tsx，点击联赛后画面
 * 静止数秒。本文件让路由切换后第一帧就渲染骨架。
 *
 * 结构与 `[[...tab]]/page.tsx` 逐段对齐（Round 35-B 审计修正版）：
 *   mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5
 *   └ .fm-glass overflow-clip md:rounded-[10px]
 *      ├ 页头：40px 联赛图标 + 联赛名/国家·赛季 + 赛季胶囊（26px 高、圆角 6）+ 星标
 *      ├ TabBarSkeleton（真实几何：内层 max-w-1000 居中、px-2.5 py-3、17px）
 *      └ overview 两栏（1fr + clamp(360px,26%,430px)）：
 *          左 = 积分榜（表头 32 + 8 行 ×38）+ 下方球员榜 3 列卡
 *          右 = 赛程与赛果（14 行，sticky top-110）
 *
 * 审计修正的关键点（初版把左右栏放反了）：左栏是积分榜、右栏是赛程；
 * 积分榜行高 38、表头 32；赛程行高 39。
 *
 * 视觉只用冷雾令牌与 `.fm-skeleton`，浅/深色自动适配；宽度走 flex/百分比，
 * 1440 与 390×844 均无横向溢出。
 */
import { TabBarSkeleton } from "@/components/skeletons/TabBarSkeleton";

const TAB_WIDTHS = [28, 28, 42, 28, 28] as const;

/** 积分榜：名次 / 队徽 / 队名 / 场次 / 净胜 / 积分（移动端隐藏中间列）。 */
const TABLE_ROWS = [
  { name: 104 },
  { name: 88 },
  { name: 116 },
  { name: 96 },
  { name: 108 },
  { name: 84 },
  { name: 98 },
  { name: 110 },
] as const;

/** 赛程行：日期 40 + 主队名 + 比分 + 客队名。 */
const FIXTURE_ROWS = [
  { home: 78, away: 84 },
  { home: 92, away: 68 },
  { home: 70, away: 96 },
  { home: 86, away: 74 },
  { home: 104, away: 66 },
  { home: 74, away: 88 },
  { home: 90, away: 72 },
  { home: 82, away: 94 },
  { home: 66, away: 100 },
  { home: 96, away: 70 },
  { home: 78, away: 86 },
  { home: 88, away: 76 },
  { home: 72, away: 92 },
  { home: 98, away: 68 },
] as const;

function HeadSkeleton({ width, className = "" }: { width: number; className?: string }) {
  return (
    <div
      className={`mt-1 border-b px-4 pb-1.5 pt-3 ${className}`}
      style={{ borderColor: "var(--fm-line)" }}
    >
      <span className="fm-skeleton block h-[14px]" style={{ width }} />
    </div>
  );
}

export default function LeaguePageLoading() {
  return (
    <div
      className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5"
      aria-busy="true"
      aria-label="联赛数据加载中"
      data-p8="league-loading"
    >
      <span className="sr-only" role="status">
        联赛数据加载中…
      </span>

      <div className="fm-glass overflow-clip md:rounded-[10px]">
        {/* ① 页头（px-4 py-3.5、40px 图标、赛季胶囊 26 高圆角 6、星标 27） */}
        <div className="flex items-center gap-3 px-4 py-3.5">
          <span className="fm-skeleton h-10 w-10 shrink-0" style={{ borderRadius: 8 }} />
          <div className="min-w-0 flex-1">
            <span className="fm-skeleton block h-[16px] w-[144px]" />
            <span className="fm-skeleton mt-[6px] block h-[13px] w-[128px]" />
          </div>
          <span
            className="fm-skeleton h-[26px] w-[92px] shrink-0"
            style={{ borderRadius: 6 }}
          />
          <span className="fm-skeleton h-[19px] w-[19px] shrink-0" style={{ borderRadius: 9999 }} />
        </div>

        {/* ② TabBar（内层 max-w-1000 居中） */}
        <TabBarSkeleton widths={[...TAB_WIDTHS]} />

        {/* ③ 两栏：左 = 积分榜 + 球员榜；右 = 赛程与赛果（sticky top-110） */}
        <div className="pb-2 lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(360px,26%,430px)] lg:items-start lg:gap-4 lg:px-3">
          <div className="min-w-0">
            {/* 积分榜：表头 32 + 8 行 ×38 */}
            <HeadSkeleton width={64} />
            <div className="px-3 pt-2">
              <div
                className="overflow-hidden rounded-[8px] border"
                style={{ borderColor: "var(--fm-line)" }}
              >
                <div
                  className="flex h-8 items-center gap-2 border-b px-2.5"
                  style={{ borderColor: "var(--fm-line-soft)" }}
                >
                  <span className="fm-skeleton h-[11px] w-[26px]" />
                  <span className="fm-skeleton h-[11px] w-[48px]" />
                  <span className="fm-skeleton ml-auto h-[11px] w-[26px]" />
                </div>
                {TABLE_ROWS.map((row, index) => (
                  <div
                    key={index}
                    className="flex h-[38px] items-center gap-2 border-b px-2.5 last:border-0"
                    style={{ borderColor: "var(--fm-line-soft)" }}
                  >
                    <span className="fm-skeleton h-[11px] w-[16px] shrink-0" />
                    <span
                      className="fm-skeleton h-[17px] w-[17px] shrink-0"
                      style={{ borderRadius: 9999 }}
                    />
                    <span
                      className="fm-skeleton h-[12px] flex-1"
                      style={{ maxWidth: row.name }}
                    />
                    <span className="fm-skeleton ml-auto h-[12px] w-[24px]" />
                  </div>
                ))}
              </div>
            </div>

            {/* 球员榜：3 列卡（卡头 36 + 5 行 ×38），低于首屏但在首屏底部露出 */}
            <div className="mt-4 grid gap-2.5 px-3 py-3 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((card) => (
                <div
                  key={card}
                  className="overflow-hidden rounded-[8px] border"
                  style={{ borderColor: "var(--fm-line)" }}
                >
                  <div
                    className="flex h-9 items-center border-b px-2.5"
                    style={{ borderColor: "var(--fm-line-soft)" }}
                  >
                    <span className="fm-skeleton h-[12px] w-[64px]" />
                  </div>
                  {[0, 1, 2, 3, 4].map((row) => (
                    <div
                      key={row}
                      className="flex h-[38px] items-center gap-2 border-b px-2.5 last:border-0"
                      style={{ borderColor: "var(--fm-line-soft)" }}
                    >
                      <span
                        className="fm-skeleton h-[20px] w-[20px] shrink-0"
                        style={{ borderRadius: 9999 }}
                      />
                      <span className="fm-skeleton h-[12px] flex-1" style={{ maxWidth: 88 }} />
                      <span className="fm-skeleton ml-auto h-[12px] w-[28px]" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* 右栏：赛程与赛果（14 行，sticky top-110） */}
          <div className="mt-4 min-w-0 lg:col-start-2 lg:row-start-1 lg:mt-0 lg:sticky lg:top-[110px]">
            <HeadSkeleton width={92} />
            <div className="px-3 pt-2">
              <div
                className="overflow-hidden rounded-[8px] border"
                style={{ borderColor: "var(--fm-line)" }}
              >
                {FIXTURE_ROWS.map((row, index) => (
                  <div
                    key={index}
                    className="flex h-[39px] items-center gap-2 border-b px-2.5 last:border-0"
                    style={{ borderColor: "var(--fm-line-soft)" }}
                  >
                    <span className="fm-skeleton h-[12px] w-[40px] shrink-0" />
                    <span className="fm-skeleton h-[12px] shrink-0" style={{ width: row.home }} />
                    <span
                      className="fm-skeleton mx-auto h-[18px] w-[40px] shrink-0"
                      style={{ borderRadius: 4 }}
                    />
                    <span className="fm-skeleton h-[12px] shrink-0" style={{ width: row.away }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
