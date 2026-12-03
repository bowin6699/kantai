import fs from "node:fs";
import { getDb, getDbPath, getMatch } from "@/lib/db";
import { FM_ORIGIN, UA, upstreamUrl } from "@/lib/fotmob";
import { ingestMatchDetails } from "@/lib/matchIngest";

/**
 * Dev-only match backfill.
 *
 *   curl -s "http://localhost:3000/api/db/backfill?league=47&season=2026/2027&limit=20" | python3 -m json.tool
 *
 * Reads a league's schedule (`data/leagues?id=…&season=…`), keeps finished
 * matches only, then fetches `data/matchDetails?matchId=…` for each one and
 * hands the payload to `ingestMatchDetails`. At most 100 matches per call and
 * two upstream requests in flight, so a typo cannot hammer FotMob.
 *
 * Response: `{ matches, events, bytes, elapsedMs, dbSize }` — rows written,
 * raw matchDetails payload bytes downloaded, wall time, and the size of the
 * SQLite file after a best-effort WAL checkpoint.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const CONCURRENCY = 2;

type JsonObject = Record<string, unknown>;

function rec(value: unknown): JsonObject | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function id(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 0 ? Math.trunc(value) : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value);
    return parsed > 0 ? parsed : null;
  }
  return null;
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

interface ScheduleMatch {
  id: number;
  utcTime: string | null;
}

/**
 * Both league payload shapes are accepted: current responses put the fixtures
 * under `fixtures.allMatches`, older ones under `matches.allMatches`.
 */
function finishedMatches(data: unknown): ScheduleMatch[] {
  const root = rec(data);
  const current = arr(rec(root?.fixtures)?.allMatches);
  const legacy = arr(rec(root?.matches)?.allMatches);
  const rows = current.length ? current : legacy;

  const matches: ScheduleMatch[] = [];
  const seen = new Set<number>();

  for (const item of rows) {
    const match = rec(item);
    const status = rec(match?.status);
    if (status?.finished !== true || status?.cancelled === true) continue;
    const matchId = id(match?.id);
    if (matchId === null || seen.has(matchId)) continue;
    seen.add(matchId);
    matches.push({ id: matchId, utcTime: str(status.utcTime) });
  }

  // Oldest first: repeated runs with a small limit backfill the same prefix.
  matches.sort((a, b) => (a.utcTime ?? "").localeCompare(b.utcTime ?? ""));
  return matches;
}

interface Payload {
  data: unknown;
  bytes: number;
}

/** Raw upstream fetch so `bytes` is the real Content-Length, not a re-encoding. */
async function fetchJson(path: string): Promise<Payload> {
  const response = await fetch(upstreamUrl(path), {
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/plain, */*",
      Referer: `${FM_ORIGIN}/`,
      "Accept-Language": "en-US,en;q=0.9",
    },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`upstream ${response.status} for ${path}`);
  const buffer = await response.arrayBuffer();
  const text = Buffer.from(buffer).toString("utf8");
  const data: unknown = JSON.parse(text);
  return { data, bytes: buffer.byteLength };
}

function databaseSize(): number {
  try {
    // Fold the WAL back into the main file so stat() reports one number.
    getDb().exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } catch {
    // A concurrent reader can block the checkpoint; the size is still useful.
  }
  try {
    return fs.statSync(getDbPath()).size;
  } catch {
    return 0;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function GET(request: Request): Promise<Response> {
  if (process.env.NODE_ENV === "production") {
    return new Response("not found", { status: 404 });
  }

  const url = new URL(request.url);
  const league = id(url.searchParams.get("league"));
  if (league === null) {
    return Response.json(
      { error: "league must be a positive integer" },
      { status: 400 },
    );
  }

  const rawLimit = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(MAX_LIMIT, Math.max(1, rawLimit))
    : DEFAULT_LIMIT;
  const rawOffset = Number.parseInt(url.searchParams.get("offset") ?? "", 10);
  const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;
  const refresh = url.searchParams.get("refresh") === "1";
  const season = str(url.searchParams.get("season"));

  const started = Date.now();
  let matches = 0;
  let events = 0;
  let bytes = 0;
  let lastTotal = 0;

  try {
    const query = new URLSearchParams({ id: String(league) });
    if (season) query.set("season", season);
    const schedule = await fetchJson(`data/leagues?${query.toString()}`);
    const all = finishedMatches(schedule.data);
    lastTotal = all.length;
    const window = all.slice(offset, offset + limit);
    // Already-mirrored matches are skipped by default: re-running a page is
    // cheap, and each skip saves ~320 KB of upstream traffic.
    const selected = refresh
      ? window
      : window.filter((entry) => getMatch(entry.id) === null);

    for (let i = 0; i < selected.length; i += CONCURRENCY) {
      const batch = selected.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        batch.map(async (entry) => {
          try {
            const payload = await fetchJson(
              `data/matchDetails?matchId=${entry.id}`,
            );
            const counts = ingestMatchDetails(payload.data);
            return { ...counts, bytes: payload.bytes };
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            console.warn(`[db/backfill] match ${entry.id} skipped: ${message}`);
            return null;
          }
        }),
      );

      for (const result of results) {
        if (result === null) continue;
        matches += result.matches;
        events += result.events;
        bytes += result.bytes;
      }

      if (i + CONCURRENCY < selected.length) await sleep(100);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ error: message }, { status: 500 });
  }

  return Response.json({
    matches,
    events,
    bytes,
    offset,
    nextOffset: offset + limit,
    hasMore: offset + limit < lastTotal,
    elapsedMs: Date.now() - started,
    dbSize: databaseSize(),
  });
}