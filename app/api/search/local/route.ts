import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 本地搜索：直接查 SQLite（五大联赛的球队/球员/联赛 + 已回填比赛）。
 *
 * 只负责「本地确实有、能直接跳转」的条目，返回结构贴近上游 suggest，
 * 前端把它和上游结果合并去重即可。查不到就返回空，不报错——本机还没
 * seed 时搜索仍然要靠上游。
 */
type Row = Record<string, unknown>;

const like = (q: string) => `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const type = req.nextUrl.searchParams.get("type") ?? "all";
  if (q.length < 1) return NextResponse.json({ items: [] });

  try {
    const db = getDb();
    const p = like(q);
    const items: Row[] = [];
    const want = (t: string) => type === "all" || type === t;

    if (want("team")) {
      const teams = db
        .prepare(
          `SELECT t.id, t.name, t.zh_name, t.league_id, l.zh_name AS league_zh, l.name AS league_name
             FROM teams t LEFT JOIN leagues l ON l.id = t.league_id
            WHERE t.zh_name LIKE ? ESCAPE '\\' OR t.name LIKE ? ESCAPE '\\'
            ORDER BY (t.zh_name = ?) DESC, t.updated_at DESC LIMIT 8`,
        )
        .all(p, p, q) as Row[];
      for (const r of teams) {
        items.push({
          type: "team",
          id: String(r.id),
          // name 保持中文展示名（顶栏 SearchBox 直接显示）；nameEn 是英文原名，
          // 供 /search 在静态词典缺中文条目时补查上游 suggest。
          name: r.zh_name ?? r.name,
          nameEn: r.name,
          leagueName: r.league_zh ?? r.league_name ?? undefined,
          leagueId: r.league_id ? Number(r.league_id) : undefined,
          local: true,
        });
      }
    }

    if (want("player")) {
      const players = db
        .prepare(
          `SELECT p.id, p.name, p.zh_name, p.team_id, t.zh_name AS team_zh, t.name AS team_name
             FROM players p LEFT JOIN teams t ON t.id = p.team_id
            WHERE p.zh_name LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\'
            ORDER BY (p.zh_name = ?) DESC, p.updated_at DESC LIMIT 10`,
        )
        .all(p, p, q) as Row[];
      for (const r of players) {
        items.push({
          type: "player",
          id: String(r.id),
          name: r.zh_name ?? r.name,
          nameEn: r.name,
          teamName: r.team_zh ?? r.team_name ?? undefined,
          teamId: r.team_id ? Number(r.team_id) : undefined,
          local: true,
        });
      }
    }

    if (want("league")) {
      const leagues = db
        .prepare(
          `SELECT id, name, zh_name FROM leagues
            WHERE zh_name LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\'
            ORDER BY (zh_name = ?) DESC, updated_at DESC LIMIT 6`,
        )
        .all(p, p, q) as Row[];
      for (const r of leagues) {
        items.push({
          type: "league",
          id: String(r.id),
          name: r.zh_name ?? r.name,
          nameEn: r.name,
          local: true,
        });
      }
    }

    if (want("match")) {
      const matches = db
        .prepare(
          `SELECT m.id, m.home_id, m.away_id, m.home_score, m.away_score, m.utc_time,
                  m.status, m.round,
                  ht.zh_name AS home_zh, ht.name AS home_name,
                  at.zh_name AS away_zh, at.name AS away_name,
                  lzh.zh_name AS league_zh, lzh.name AS league_name
             FROM matches m
             LEFT JOIN teams ht ON ht.id = m.home_id
             LEFT JOIN teams at ON at.id = m.away_id
             LEFT JOIN leagues lzh ON lzh.id = m.league_id
            WHERE ht.zh_name LIKE ? ESCAPE '\\' OR ht.name LIKE ? ESCAPE '\\'
               OR at.zh_name LIKE ? ESCAPE '\\' OR at.name LIKE ? ESCAPE '\\'
            ORDER BY m.utc_time DESC LIMIT 8`,
        )
        .all(p, p, p, p) as Row[];
      for (const r of matches) {
        const hs = r.home_score;
        const as = r.away_score;
        const finished = hs !== null && as !== null;
        items.push({
          type: "match",
          id: String(r.id),
          homeTeamId: String(r.home_id ?? 0),
          awayTeamId: String(r.away_id ?? 0),
          homeTeamName: r.home_zh ?? r.home_name,
          awayTeamName: r.away_zh ?? r.away_name,
          homeTeamNameEn: r.home_name,
          awayTeamNameEn: r.away_name,
          leagueName: r.league_zh ?? r.league_name ?? undefined,
          status: {
            utcTime: r.utc_time ?? "",
            started: finished,
            finished,
            scoreStr: finished ? `${hs} - ${as}` : "vs",
          },
          local: true,
        });
      }
    }

    return NextResponse.json({ items });
  } catch {
    return NextResponse.json({ items: [] });
  }
}
