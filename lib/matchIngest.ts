/**
 * Match-detail ingestion: fold the payload the match page already fetches
 * (`data/matchDetails?matchId=…`) into the local mirror (`matches` +
 * `match_events` in `.data/onefootball.db`).
 *
 * Only the fields the UI actually needs are stored — the upstream JSON is
 * ~250–300 KB per match, while the rows written here are a few hundred bytes.
 * Everything is synchronous and defensive: a malformed payload is ignored
 * (returns `{ matches: 0, events: 0 }`) rather than breaking a page. Every
 * write is an upsert, so calling this twice for the same match is idempotent.
 *
 * Event normalisation (see docs/round-6/01-match-ingest.md):
 *  - `Goal`                    -> type "Goal"
 *  - `Card` + `card` colour    -> "YellowCard" | "RedCard" | "YellowRedCard"
 *  - `Substitution`            -> type "Substitution", player_id = player coming
 *                                 on, detail = "out: <player leaving>"
 *  - `AddedTime`, `Half`, …    -> ignored (structural markers, not events)
 *
 * `match_events` has no surrogate id and its primary key is
 * `(match_id, minute, type, player_id)`. SQLite treats NULLs as distinct, so
 * team-only events are normalised to `player_id = 0`; substitutions use the
 * incoming player id so several subs in the same minute stay distinct.
 */

import { transaction, upsertEvent, upsertMatch } from "./db";
import type { EventInput } from "./db";

export interface MatchIngestCounts {
  matches: number;
  events: number;
}

type JsonObject = Record<string, unknown>;

/** Narrow `unknown` to a plain JSON object (arrays and null are rejected). */
function rec(value: unknown): JsonObject | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function int(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Positive upstream id: general ids are strings, header ids are numbers. */
function id(value: unknown): number | null {
  const parsed = int(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Normalise whatever timestamp upstream sent to an ISO-8601 UTC string. */
function isoUtc(value: unknown): string | null {
  const text = str(value);
  if (!text) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function truthy(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    return text !== "" && text !== "false" && text !== "0" && text !== "null";
  }
  return false;
}

/** Final score from `header.teams`, matched by team id (order is not trusted). */
function scoreFor(teams: unknown[], teamId: number | null): number | null {
  if (teamId === null) return null;
  for (const item of teams) {
    const team = rec(item);
    if (team !== null && id(team.id) === teamId) return int(team.score);
  }
  return null;
}

function playerIdOf(event: JsonObject): number | null {
  return id(event.playerId) ?? id(rec(event.player)?.id);
}

function assistNameOf(event: JsonObject): string | null {
  const assist = str(rec(event.assistPlayer)?.name);
  if (assist) return assist;
  const text = str(event.assistStr);
  if (!text) return null;
  return text.replace(/^assist(ed)?\s+by\s+/i, "").trim() || null;
}

function mapEvent(
  event: JsonObject,
  matchId: number,
  homeId: number | null,
  awayId: number | null,
): EventInput | null {
  const rawType = str(event.type) ?? "";
  const lowerType = rawType.toLowerCase();

  let type: string;
  let playerId: number | null = null;
  let detail: string | null = null;

  if (lowerType.includes("substitution")) {
    const swap = arr(event.swap);
    const incoming = rec(swap[0]);
    const outgoing = rec(swap[1]);
    type = "Substitution";
    playerId = id(incoming?.id);
    const inName = str(incoming?.name);
    const outName = str(outgoing?.name);
    detail = outName ? `out: ${outName}` : inName ? `in: ${inName}` : null;
  } else if (lowerType.includes("card")) {
    const cardText = str(event.card) ?? rawType;
    const cardLower = cardText.toLowerCase();
    if (cardLower.includes("yellow") && cardLower.includes("red")) {
      type = "YellowRedCard";
    } else if (cardLower.includes("red")) {
      type = "RedCard";
    } else {
      type = "YellowCard";
    }
    playerId = playerIdOf(event);
    detail = str(event.card);
  } else if (lowerType.includes("goal")) {
    type = "Goal";
    playerId = playerIdOf(event);
    const ownGoal = truthy(event.ownGoal);
    const assistName = assistNameOf(event);
    detail = ownGoal
      ? "own goal"
      : str(event.goalDescription) ?? (assistName ? `assist: ${assistName}` : null);
  } else {
    // AddedTime / Half / period markers — not real match events.
    return null;
  }

  const minute = int(event.time) ?? int(event.timeStr) ?? 0;
  const isHome = event.isHome === true ? true : event.isHome === false ? false : null;
  const teamId = isHome === true ? homeId : isHome === false ? awayId : null;

  return {
    match_id: matchId,
    minute,
    type,
    team_id: teamId,
    player_id: playerId ?? 0,
    detail,
  };
}

/**
 * Store one `data/matchDetails` payload. Returns how many match/event rows were
 * written; a payload without a usable `general.matchId` returns zeros and never
 * throws. Re-running with the same payload changes nothing (upserts on the
 * natural keys) and returns the same counts.
 */
export function ingestMatchDetails(data: unknown): MatchIngestCounts {
  const zero: MatchIngestCounts = { matches: 0, events: 0 };
  const root = rec(data);
  if (!root) return zero;

  const general = rec(root.general);
  if (!general) return zero;
  const matchId = id(general.matchId);
  if (matchId === null) return zero;

  const header = rec(root.header);
  const status = rec(header?.status);
  const teams = arr(header?.teams);
  const homeId = id(rec(general.homeTeam)?.id);
  const awayId = id(rec(general.awayTeam)?.id);

  const finished = status?.finished === true;
  const started = status?.started === true;
  const cancelled = status?.cancelled === true;
  const statusText =
    str(rec(status?.reason)?.short) ??
    (cancelled ? "CANCELLED" : finished ? "FT" : started ? "LIVE" : "NS");

  const utcTime =
    isoUtc(general.matchTimeUTCDate) ??
    isoUtc(status?.utcTime) ??
    isoUtc(general.matchTimeUTC);

  const factBlock = rec(rec(rec(root.content)?.matchFacts)?.events);
  const rawEvents = arr(factBlock?.events);
  const events: EventInput[] = [];
  const seen = new Set<string>();

  for (const item of rawEvents) {
    const event = rec(item);
    if (event === null) continue;
    const mapped = mapEvent(event, matchId, homeId, awayId);
    if (mapped === null) continue;
    // Collapse duplicates in the payload itself; the same key is also what
    // ON CONFLICT(match_id, minute, type, player_id) dedupes across calls.
    const key = `${mapped.minute ?? 0}|${mapped.type}|${mapped.player_id ?? 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(mapped);
  }

  return transaction(() => {
    upsertMatch({
      id: matchId,
      league_id: id(general.leagueId) ?? id(general.parentLeagueId),
      utc_time: utcTime,
      home_id: homeId,
      away_id: awayId,
      home_score: scoreFor(teams, homeId),
      away_score: scoreFor(teams, awayId),
      status: statusText,
      round: str(general.matchRound) ?? str(general.leagueRoundName),
    });
    for (const event of events) upsertEvent(event);
    return { matches: 1, events: events.length };
  });
}