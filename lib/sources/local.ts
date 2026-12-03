/**
 * 本地镜像兜底：最后一层防线。
 *
 * fotmob、ESPN 都挂掉时，用 SQLite 里的 6.3 万场赛程 / 44 万条事件撑住页面。
 * 数据可能不是最新（增量抓取有延迟），但「有东西看」远好过 502。
 */

import { getDb } from "@/lib/db";
import type { FmLeagueGroup, FmMatch, FmMatchesResponse } from "@/lib/fotmob";

interface Row {
  id: number;
  league_id: number | null;
  utc_time: string | null;
  home_id: number | null;
  away_id: number | null;
  home_score: number | null;
  away_score: number | null;
  status: string | null;
  round: string | null;
  home_name: string | null;
  away_name: string | null;
  league_name: string | null;
  ccode: string | null;
}

function statusOf(r: Row): FmMatch["status"] {
  const st = (r.status ?? "NS").toLowerCase();
  const finished = st === "ft" || st.includes("ft");
  const cancelled = st.includes("cancel");
  const started = finished || st === "live" || st === "1h" || st === "2h" || st === "ht";
  const scoreStr =
    r.home_score !== null && r.away_score !== null && started && !cancelled
      ? `${r.home_score} - ${r.away_score}`
      : undefined;
  return {
    utcTime: r.utc_time ?? new Date().toISOString(),
    started,
    finished,
    cancelled,
    scoreStr,
    liveTime: started && !finished ? { short: "直播中" } : undefined,
  };
}

/** `data/matches?date=YYYYMMDD` 的本地实现（UTC 日期，与上游语义一致）。 */
export function localMatchesByDate(date: string): FmMatchesResponse {
  const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  let rows: Row[] = [];
  try {
    rows = getDb()
      .prepare(
        `SELECT m.id, m.league_id, m.utc_time, m.home_id, m.away_id,
                m.home_score, m.away_score, m.status, m.round,
                h.name AS home_name, a.name AS away_name,
                l.name AS league_name, l.ccode
           FROM matches m
           LEFT JOIN teams h ON h.id = m.home_id
           LEFT JOIN teams a ON a.id = m.away_id
           LEFT JOIN leagues l ON l.id = m.league_id
          WHERE substr(m.utc_time, 1, 10) = ?
          ORDER BY m.utc_time ASC`,
      )
      .all(iso) as unknown as Row[];
  } catch {
    rows = [];
  }

  const groups = new Map<number, FmLeagueGroup>();
  for (const r of rows) {
    if (r.home_id === null || r.away_id === null) continue;
    const lid = r.league_id ?? 0;
    let g = groups.get(lid);
    if (!g) {
      g = { id: lid, name: r.league_name ?? "足球", ccode: r.ccode ?? "", matches: [] };
      groups.set(lid, g);
    }
    g.matches.push({
      id: r.id,
      leagueId: lid,
      home: { id: r.home_id, name: r.home_name ?? "" },
      away: { id: r.away_id, name: r.away_name ?? "" },
      status: statusOf(r),
      tournamentStage: r.round ?? undefined,
    });
  }

  return {
    leagues: [...groups.values()].sort((a, b) => b.matches.length - a.matches.length),
    date: iso,
  };
}

/** 本地是否有这场比赛（决定比赛页能不能降级渲染）。 */
export function localMatchExists(id: number): boolean {
  try {
    const row = getDb().prepare("SELECT 1 AS ok FROM matches WHERE id = ?").get(id);
    return Boolean(row);
  } catch {
    return false;
  }
}
