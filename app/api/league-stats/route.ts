import { NextResponse } from "next/server";
import {
  getLeagueStatTable,
  getLeagueStatsMeta,
  type LeagueStatType,
} from "@/lib/leagueStats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_HEADERS = { "Cache-Control": "public, max-age=300" };

function fail(reason: string, status: number) {
  return NextResponse.json({ ok: false, reason }, { status, headers: CACHE_HEADERS });
}

function readPositiveInt(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * GET /api/league-stats?meta=1&leagueId=47
 *   → { ok, seasons, playerStats, teamStats, defaultSeasonId }
 *
 * GET /api/league-stats?leagueId=47&seasonId=36781&type=players&stat=goals
 *   → { ok, rows, stat, seasonId, type }
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const leagueId = readPositiveInt(searchParams.get("leagueId"));
  if (leagueId === null) return fail("invalid_league_id", 400);

  const isMeta = searchParams.get("meta") === "1";
  if (isMeta) {
    const meta = await getLeagueStatsMeta(leagueId);
    if (!meta) return fail("upstream_unavailable", 502);
    return NextResponse.json(
      {
        ok: true,
        seasons: meta.seasons,
        playerStats: meta.playerStats,
        teamStats: meta.teamStats,
        defaultSeasonId: meta.defaultSeasonId,
      },
      { headers: CACHE_HEADERS },
    );
  }

  const type: LeagueStatType = searchParams.get("type") === "teams" ? "teams" : "players";
  const seasonId = readPositiveInt(searchParams.get("seasonId"));
  if (seasonId === null) return fail("invalid_season_id", 400);

  const stat = (searchParams.get("stat") ?? "").trim();
  if (!stat) return fail("invalid_stat", 400);

  // 用 meta 里的 statsList 校验统计项，避免把球员统计名误传给 type=teams
  // （上游此时会静默返回球员数据）。
  const meta = await getLeagueStatsMeta(leagueId);
  if (!meta) return fail("upstream_unavailable", 502);
  const allowed = (type === "teams" ? meta.teamStats : meta.playerStats).some(
    (entry) => entry.name === stat,
  );
  if (!allowed) return fail("invalid_stat", 400);

  const rows = await getLeagueStatTable(leagueId, seasonId, type, stat);
  if (!rows) return fail("upstream_unavailable", 502);

  return NextResponse.json(
    { ok: true, rows, stat, seasonId, type },
    { headers: CACHE_HEADERS },
  );
}
