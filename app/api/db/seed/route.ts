import { NextResponse } from "next/server";
import { fm } from "@/lib/fotmob";
import { addCounts, ingestLeaguePayload, ingestTeamPayload } from "@/lib/ingest";
import type { IngestCounts } from "@/lib/ingest";
import { stats } from "@/lib/db";
import type { LeaguePayloadJson } from "@/lib/ingest";

/**
 * Dev-only seed: fills the local mirror (`.data/onefootball.db`) from the
 * top-5 European leagues without crawling the whole site.
 *
 *   curl -s "http://localhost:3000/api/db/seed" | python3 -m json.tool
 *
 * For every league it stores the league row and its 18–20 teams, then pulls
 * each team page once to store the squad (~2 700 players). ~100 upstream
 * requests, a couple of minutes on first run; safe to re-run (upserts).
 *
 * Not available in production builds: seeding happens on the machine that owns
 * the database file, and the deployed site keeps filling it lazily as pages are
 * visited.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LEAGUES = [47, 87, 54, 55, 53]; // 英超 西甲 德甲 意甲 法甲
const CONCURRENCY = 4;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function seed(): Promise<{
  counts: IngestCounts;
  stats: ReturnType<typeof stats>;
  elapsedMs: number;
}> {
  const started = Date.now();
  const counts: IngestCounts = { leagues: 0, teams: 0, players: 0 };

  for (const leagueId of LEAGUES) {
    let league: LeaguePayloadJson | null = null;
    try {
      league = await fm<LeaguePayloadJson>(`data/leagues?id=${leagueId}`, {
        revalidate: 0,
      });
    } catch {
      continue;
    }
    addCounts(counts, ingestLeaguePayload(league, String(leagueId)));

    const teamIds = (league?.table?.[0]?.data?.table?.all ?? [])
      .map((row) => row?.id)
      .filter((id): id is number => typeof id === "number" && id > 0);

    for (let i = 0; i < teamIds.length; i += CONCURRENCY) {
      const batch = teamIds.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        batch.map(async (teamId) => {
          try {
            const team = await fm<unknown>(`data/teams?id=${teamId}`, {
              revalidate: 0,
            });
            return ingestTeamPayload(team);
          } catch {
            return null;
          }
        }),
      );
      for (const result of results) if (result) addCounts(counts, result);
      await sleep(250); // be polite to the upstream API
    }
  }

  return { counts, stats: stats(), elapsedMs: Date.now() - started };
}

export async function GET(): Promise<Response> {
  if (process.env.NODE_ENV === "production") {
    return new Response("not found", { status: 404 });
  }
  try {
    return NextResponse.json(await seed());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}