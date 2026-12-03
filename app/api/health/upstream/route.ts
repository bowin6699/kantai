/**
 * 上游闸门监控：令牌桶实时状态 + 快照目录体积。
 *
 *   curl -s http://127.0.0.1:3100/api/health/upstream | jq
 *   curl -s "http://127.0.0.1:3100/api/health/upstream?reset=1"   # 仅本机可清空
 *
 * 关注指标：
 *   allowed   —— 允许出网的取数次数（≈ 上游请求数，命中 Next 数据缓存时不出网）
 *   denied    —— 被令牌桶拒绝的次数；持续增长说明 RPS 定得比真实流量低
 *   coalesced —— 被单飞合并掉的并发重复请求（越大越省上游额度）
 *   snapshots —— 走磁盘快照兜底的次数；和 denied 大致同量级属正常
 *   tokens    —— 当前剩余令牌；长期贴近 0 说明在打满
 *   singleflight —— 今日赛程的 25s 微缓存 / 进程内单飞统计：upstreamFetches
 *     是真正出网次数，microHits 是命中 25s 微缓存次数（两者比值即缓存命中率）。
 */

import { NextRequest } from "next/server";
import { guardSnapshot, resetGuardStats } from "@/lib/upstreamGuard";
import { snapshotStats } from "@/lib/fmSnapshot";
import { ingestThrottleSize } from "@/lib/ingestThrottle";
import { resetSingleflightStats, singleflightStats } from "@/lib/matchesSingleflight";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").split(":")[0];
  const local = host === "127.0.0.1" || host === "localhost";
  const wantsReset = req.nextUrl.searchParams.get("reset") === "1";

  if (wantsReset && local) {
    resetGuardStats();
    resetSingleflightStats();
  }
  const guard = guardSnapshot();
  const sf = singleflightStats();
  const snap = await snapshotStats();

  return Response.json(
    {
      guard,
      singleflight: sf,
      snapshot: snap,
      ingestThrottleEntries: ingestThrottleSize(),
      hostAllowedReset: local,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
