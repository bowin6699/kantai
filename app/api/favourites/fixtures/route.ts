import { NextResponse } from "next/server";

import { fm, shiftDate, ymd } from "@/lib/fotmob";
import type { FmMatch, FmMatchesResponse } from "@/lib/fotmob";

export const dynamic = "force-dynamic";

/**
 * 关注球队的近期赛程（/favourites 用）。
 *
 * GET /api/favourites/fixtures?ids=8456,9825&days=10
 *   → 返回按时间升序的未来 N 天内、主客任一方是这些球队的比赛（最多 12 场）。
 *
 * 逐日拉 `data/matches?date=`（走 BFF 同一条缓存链路，单日命中缓存时几乎零成本），
 * 再在服务端按球队 id 过滤，避免把整天的几百场比赛发给浏览器。
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ids = new Set(
    (searchParams.get("ids") ?? "")
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((v) => Number.isFinite(v) && v > 0),
  );
  if (ids.size === 0) return NextResponse.json({ matches: [] });

  const days = Math.min(14, Math.max(1, Number(searchParams.get("days") ?? 10) || 10));
  const today = ymd(new Date());
  const now = Date.now();

  const picked: FmMatch[] = [];
  const seen = new Set<number>();

  for (let i = 0; i < days; i += 1) {
    const date = shiftDate(today, i);
    let payload: FmMatchesResponse | null = null;
    try {
      payload = await fm<FmMatchesResponse>(`data/matches?date=${date}`, { revalidate: 300 });
    } catch {
      // 单日失败不影响整体；继续下一天。
      continue;
    }

    for (const group of payload.leagues ?? []) {
      for (const match of group.matches ?? []) {
        if (seen.has(match.id)) continue;
        if (!ids.has(match.home?.id) && !ids.has(match.away?.id)) continue;
        if (match.status?.cancelled) continue;
        seen.add(match.id);
        picked.push(match);
      }
    }
  }

  picked.sort((a, b) => new Date(a.status?.utcTime ?? 0).getTime() - new Date(b.status?.utcTime ?? 0).getTime());

  // 只保留未完赛（或正在进行）的最近 12 场；已完赛的放在后面最多 3 场。
  const upcoming = picked.filter((m) => !m.status?.finished);
  const finished = picked.filter((m) => m.status?.finished).slice(-3);
  const matches = [...upcoming, ...finished].slice(0, 12);

  return NextResponse.json({
    matches: matches.map((m) => ({
      id: m.id,
      leagueId: m.leagueId,
      utcTime: m.status?.utcTime ?? "",
      started: Boolean(m.status?.started),
      finished: Boolean(m.status?.finished),
      scoreStr: m.status?.scoreStr ?? "",
      home: { id: m.home?.id, name: m.home?.name, score: m.home?.score },
      away: { id: m.away?.id, name: m.away?.name, score: m.away?.score },
    })),
    now,
  });
}
