import type { FmMatchesResponse } from "@/lib/fotmob";
import { fm } from "@/lib/fotmob";
import { readSnapshot, TODAY_SNAPSHOT_MAX_AGE_MS } from "@/lib/fmSnapshot";
import { MATCHES_TODAY_LIVE_REVALIDATE, matchesDateRevalidate } from "@/lib/matchTtl";
import { mergeTodayLiveIfNeeded, siteYmd } from "@/lib/todayLiveMerge";
import HomeClient from "@/components/home/HomeClient";

/**
 * 首页改成「服务端预取 + 客户端接管」：
 * 之前整页是 "use client"，首屏 HTML 里没有任何比赛（只有「今天 0 场」），
 * 文本抓取器和慢网络用户都会看到空页面。现在服务端先取一次当日赛程，
 * 客户端拿到同一份数据后只负责交互（切日期、筛选、轮询直播）。
 *
 * Round 28：首页 HTML 里嵌的就是「今天」的比分和分钟，因此数据层必须走最快档。
 *
 * Round 37（线上事故）：`export const revalidate = 20` 只控制「后台重建节奏」，
 * ISR 过期后请求会**先拿到旧 HTML**（`x-nextjs-cache: STALE`），后台再生成 ——
 * 而重建只在有请求时触发。低流量时段（实测 47% 的请求间隔 >20s、最长 2h07m）
 * 首屏就会吐出几分钟到两小时前的分钟数（详情页 MISS 现场渲染却是新的）。
 * 因此首页改为 `force-dynamic`：每次请求都现场取数，新鲜度交给
 * `matchesSingleflight` 的 20/25s 进程内微缓存 + singleflight + 跨零点合并兜住，
 * 冷开首页第一眼滞后从「距上次请求间隔」降到 ≤25s，同时减少 route-cache 写入。
 *
 * Round 32：`data/matches?date=` 是 UTC 日历日，北京 22:30–23:45 开球的欧洲比赛
 * 过 00:00 后仍 keep 在「昨天」桶里。首页 SSR 也必须像 BFF 一样把昨天桶里仍在踢的
 * 场次并进首屏数据，否则首屏 LIVE 数为 0（客户端补取前的那几秒/无 JS 场景）。
 */
export const dynamic = "force-dynamic";

export default async function Page() {
  const now = new Date();
  // 「今天」统一用站点时区（Asia/Shanghai）：与 BFF isTodayDate、客户端 siteToday 同口径。
  const date = siteYmd(now);

  let initialData: FmMatchesResponse | null = null;
  try {
    // 与 BFF 同一套分级策略（今天 20/30s、历史 6–24h、未来 15–30min），
    // 保证首页首屏与服务端接口的取数节奏一致。
    initialData = await fm<FmMatchesResponse>(`data/matches?date=${date}`, {
      revalidate: matchesDateRevalidate(date) ?? MATCHES_TODAY_LIVE_REVALIDATE,
    });
  } catch {
    // Round 40：上游 401/抖动时不再直接退成空首屏 —— 先尝试读同 key 的近期本机快照
    // 兜底（≤120s，避免把开球前的陈旧静态比分当实时数据）。客户端拿到 initialData 后
    // 仍会按 30s 轮询静默刷新并用实时数据覆盖，无 JS 场景也至少能看到赛程骨架。
    try {
      const snap = await readSnapshot(`data/matches?date=${date}`, {
        maxAgeMs: TODAY_SNAPSHOT_MAX_AGE_MS,
      });
      if (snap) initialData = JSON.parse(snap) as FmMatchesResponse;
    } catch {
      initialData = null; // 快照也不可用时交给客户端补取 / 备用源
    }
  }

  if (initialData) {
    // 昨天桶走 Next Data Cache（与 BFF 分级一致，最多多一次取数），
    // 取不到时 mergeTodayLiveIfNeeded 静默降级为原始今天数据。
    const merged = await mergeTodayLiveIfNeeded(date, initialData, (yesterdayDate) =>
      fm<FmMatchesResponse>(`data/matches?date=${yesterdayDate}`, {
        revalidate: matchesDateRevalidate(yesterdayDate) ?? 120,
      }).catch(() => null),
    );
    initialData = merged.data;
  }

  return <HomeClient initialDate={date} initialData={initialData} />;
}
