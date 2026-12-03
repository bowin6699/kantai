import { after } from "next/server";

import { HighlightCard } from "@/components/match/HighlightCard";
import { isMatchedHighlight, type HighlightQuery } from "@/lib/highlights";
import {
  lookupHighlightsCache,
  refreshMatchHighlights,
} from "@/lib/sources/hoofoot";
import type { MatchGeneral, MatchHeader } from "@/lib/matchTypes";

/**
 * 站内播放依赖 HLS 代理（`NEXT_PUBLIC_HL_PROXY_BASE`，Cloudflare Worker 白名单）。
 *
 * 在服务端读环境变量后作为纯布尔值传给客户端，避免客户端因公共变量未内联而误判：
 * 静态引用会在 next build 时被内联；再补一次动态查找，兜底构建期未内联、
 * 但运行期 `.env.local` 可达的部署方式。
 */
function isStreamProxyConfigured(): boolean {
  const base =
    process.env.NEXT_PUBLIC_HL_PROXY_BASE ??
    process.env["NEXT_PUBLIC_HL_PROXY_BASE"];
  return Boolean(base && base.trim());
}

function buildQuery(general: MatchGeneral, header: MatchHeader): HighlightQuery {
  return {
    matchId: general.matchId,
    homeName: general.homeTeam.name,
    awayName: general.awayTeam.name,
    utcTime: header.status.utcTime || general.matchTimeUTCDate || null,
    finished: header.status.finished,
    leagueName: general.leagueName,
  };
}

/**
 * 调度后台刷新（绝不阻塞本次渲染 / 响应）。
 *
 * 优先 Next `after()`：响应发出后在本请求生命周期内执行；若当前不在请求作用域
 * （例如内部渲染路径）`after()` 会 throw，退化为 fire-and-forget。
 * `refreshMatchHighlights()` 自身永不 throw，且按 matchId 单飞，重复调度无副作用。
 */
function scheduleRefresh(query: HighlightQuery): void {
  try {
    after(() => refreshMatchHighlights(query));
  } catch {
    void refreshMatchHighlights(query);
  }
}

/**
 * 比赛详情页「比赛集锦」区块（服务端组件，挂在 summary tab、MomentumChart 正上方）。
 *
 * Round 30：**同步只读缓存，首字节路径不再 await 外网**。
 * · 只有已结束的比赛才查询；未完赛 / 未命中 / 未匹配到集锦 → `return null`，不占位；
 * · 数据流：`lookupHighlightsCache()`（内存 → SQLite，毫秒返回，绝不打外网）
 *     - `fresh` → 直接 SSR 渲染集锦卡片（结构/props 与之前完全一致）；
 *     - `stale` → 先渲染旧值，同时后台刷新 TTL；
 *     - `miss`  → 本次不渲染，同时后台补数据（下次请求命中后即出现）；
 *     - `skipped` → 未开赛 / 队名不全 / 青年队等，不查询也不刷新。
 * · 后台刷新挂在 Next `after()` 上（响应发出后执行），失败静默；它内部是
 *   matchId 级单飞 + 全局 ≥20s 外网间隔 + 6s 超时，绝不阻塞页面响应、绝不 throw。
 * · 抓取匹配逻辑仍由 `lib/sources/hoofoot.ts` 提供（契约见 `lib/highlights.ts`）。
 */
export function HighlightSection({
  general,
  header,
}: {
  general: MatchGeneral;
  header: MatchHeader;
}) {
  if (!header.status.finished) return null;

  const query = buildQuery(general, header);
  const lookup = lookupHighlightsCache(query);

  if (lookup.status === "skipped") return null;

  if (lookup.status === "miss") {
    // 未命中：本次降级为「暂无集锦」，后台补数据，失败静默。
    scheduleRefresh(query);
    return null;
  }

  if (lookup.status === "stale") {
    // 有旧值：先渲染（封面/链接不会烂），同时把缓存刷新到最新。
    scheduleRefresh(query);
  }

  if (!isMatchedHighlight(lookup.result)) return null;

  return (
    <HighlightCard data={lookup.result} streamEnabled={isStreamProxyConfigured()} />
  );
}
