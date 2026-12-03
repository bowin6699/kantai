/**
 * Lazy ingestion: turn the payloads the pages already fetch into rows in the
 * local SQLite mirror (`.data/onefootball.db`).
 *
 * Why lazy: the upstream JSON is huge (a team page is ~850 KB, a match ~300 KB)
 * so we never mirror it wholesale. Only the trimmed identities we actually
 * render are stored — teams, players, leagues and their Chinese names. Pages
 * keep reading upstream; the database grows as the site gets browsed, which is
 * also how the seed route (dev only) fills it up.
 *
 * Every helper is synchronous and defensive: a malformed payload is ignored
 * rather than letting a data mirroring failure break a page.
 */

import { upsertLeague, upsertMatch, upsertPlayer, upsertTeam } from "./db";
import { zhLeague, zhTeam } from "./zhNames";
import { zhPlayer } from "./zhPlayers";

/* ------------------------------- payloads ------------------------------- */

interface TeamMemberJson {
  id?: number;
  name?: string;
  shirtNumber?: number | null;
  role?: { key?: string } | null;
}

export interface TeamPayloadJson {
  details?: {
    id?: number;
    name?: string;
    primaryLeagueId?: number;
    primaryLeagueName?: string;
  };
  squad?: { squad?: { members?: TeamMemberJson[] }[] };
}

export interface PlayerPayloadJson {
  id?: number;
  name?: string;
  shirtNumber?: number | null;
  primaryTeam?: { teamId?: number; teamName?: string };
  positionDescription?: { primaryPosition?: { label?: string } };
}

export interface LeaguePayloadJson {
  details?: {
    id?: number;
    name?: string;
    country?: string;
    selectedSeason?: string;
  };
  table?: { data?: { table?: { all?: { id?: number; name?: string }[] } } }[];
}

/* ------------------------------- helpers -------------------------------- */

const isId = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > 0;

const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

export interface IngestCounts {
  leagues: number;
  teams: number;
  players: number;
}

const empty = (): IngestCounts => ({ leagues: 0, teams: 0, players: 0 });

/**
 * Store `null` when the dictionary has no entry instead of copying the English
 * name, so `zh_name IS NULL` stays a usable "not translated yet" signal (and
 * COALESCE keeps a later, better translation from being overwritten by a
 * fallback).
 */
function zhOrNull(name: string): string | null {
  const zh = zhPlayer(name, "zh");
  return zh === name ? null : zh;
}

/* ------------------------------- ingestion ------------------------------ */

/**
 * League page payload: `data/leagues?id=…`. Stores the league itself plus every
 * team in the table (name only — squads arrive with their own team pages).
 */
export function ingestLeaguePayload(
  data: unknown,
  fallbackId?: string,
): IngestCounts {
  const counts = empty();
  const json = data as LeaguePayloadJson | null | undefined;
  if (!json) return counts;

  const details = json.details ?? {};
  const id = isId(details.id) ? details.id : Number(fallbackId);
  if (!isId(id)) return counts;

  const name = str(details.name);
  if (name) {
    upsertLeague({
      id,
      name,
      zh_name: zhLeague(name, "zh"),
      ccode: str(details.country),
      season: str(details.selectedSeason),
    });
    counts.leagues += 1;
  }

  const rows = json.table?.[0]?.data?.table?.all ?? [];
  for (const row of rows) {
    if (!isId(row.id) || !str(row.name)) continue;
    upsertTeam({
      id: row.id,
      name: row.name as string,
      zh_name: zhTeam(row.name, "zh"),
      league_id: id,
    });
    counts.teams += 1;
  }

  return counts;
}

/**
 * Team page payload: `data/teams?id=…`. Stores the team, its primary league
 * stub and the whole squad (with Chinese names resolved from the dictionary).
 */
export function ingestTeamPayload(data: unknown): IngestCounts {
  const counts = empty();
  const json = data as TeamPayloadJson | null | undefined;
  const details = json?.details;
  if (!details || !isId(details.id) || !str(details.name)) return counts;
  const teamId = details.id;
  const teamName = details.name as string;

  if (isId(details.primaryLeagueId) && str(details.primaryLeagueName)) {
    upsertLeague({
      id: details.primaryLeagueId,
      name: details.primaryLeagueName as string,
      zh_name: zhLeague(details.primaryLeagueName as string, "zh"),
    });
    counts.leagues += 1;
  }

  upsertTeam({
    id: teamId,
    name: teamName,
    zh_name: zhTeam(teamName, "zh"),
    league_id: isId(details.primaryLeagueId) ? details.primaryLeagueId : null,
  });
  counts.teams += 1;

  for (const group of json?.squad?.squad ?? []) {
    for (const member of group?.members ?? []) {
      if (!isId(member.id) || !str(member.name)) continue;
      const name = member.name as string;
      upsertPlayer({
        id: member.id,
        name,
        zh_name: zhOrNull(name),
        team_id: teamId,
        position: str(member.role?.key),
        shirt_number:
          typeof member.shirtNumber === "number" ? member.shirtNumber : null,
      });
      counts.players += 1;
    }
  }

  return counts;
}

/** Player page payload: `data/playerData?id=…`. */
export function ingestPlayerPayload(data: unknown): IngestCounts {
  const counts = empty();
  const json = data as PlayerPayloadJson | null | undefined;
  if (!json || !isId(json.id) || !str(json.name)) return counts;
  const name = json.name as string;
  const teamId = isId(json.primaryTeam?.teamId) ? json.primaryTeam?.teamId : null;

  if (isId(teamId) && str(json.primaryTeam?.teamName)) {
    upsertTeam({
      id: teamId,
      name: json.primaryTeam?.teamName as string,
      zh_name: zhTeam(json.primaryTeam?.teamName as string, "zh"),
    });
    counts.teams += 1;
  }

  upsertPlayer({
    id: json.id,
    name,
    zh_name: zhOrNull(name),
    team_id: teamId ?? null,
    position: str(json.positionDescription?.primaryPosition?.label),
    shirt_number: typeof json.shirtNumber === "number" ? json.shirtNumber : null,
  });
  counts.players += 1;

  return counts;
}

/** Fold one page's counts into a running total. */
export function addCounts(target: IngestCounts, delta: IngestCounts): void {
  target.leagues += delta.leagues;
  target.teams += delta.teams;
  target.players += delta.players;
}

/* ------------------------------ fixtures ------------------------------- */

export interface FixtureCounts extends IngestCounts {
  matches: number;
}

interface FixtureJson {
  id?: string | number;
  round?: string;
  home?: { id?: string | number; name?: string };
  away?: { id?: string | number; name?: string };
  status?: {
    utcTime?: string;
    finished?: boolean;
    cancelled?: boolean;
    started?: boolean;
    scoreStr?: string;
    reason?: { shortKey?: string };
  };
}

function toId(v: string | number | undefined): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** `"3 - 0"` → [3, 0]；未开赛时为 null。 */
function parseScore(s: string | undefined): [number | null, number | null] {
  const m = /^(\d+)\s*[-:–]\s*(\d+)$/.exec((s ?? "").trim());
  return m ? [Number(m[1]), Number(m[2])] : [null, null];
}

/**
 * 联赛 payload 里的赛程 → `matches` 行（不含事件）。种子抓联赛时顺手把整个
 * 赛季的赛程/比分落库，这样本地搜索能搜到比赛，也给页面兜底。
 */
export function ingestFixturesFromLeague(
  data: unknown,
  fallbackLeagueId?: number | null,
): FixtureCounts {
  const empty: FixtureCounts = { leagues: 0, teams: 0, players: 0, matches: 0 };
  const root = data as {
    fixtures?: { allMatches?: FixtureJson[] };
    overview?: { leagueOverviewMatches?: FixtureJson[] };
    details?: { id?: string | number };
  } | null;
  if (!root || typeof root !== "object") return empty;

  const leagueId = toId(root.details?.id) ?? fallbackLeagueId ?? null;
  const list = [
    ...(Array.isArray(root.fixtures?.allMatches) ? root.fixtures.allMatches : []),
    ...(Array.isArray(root.overview?.leagueOverviewMatches)
      ? root.overview.leagueOverviewMatches
      : []),
  ];
  if (list.length === 0) return empty;

  const seen = new Set<number>();
  const teams = new Map<number, string>();
  let matches = 0;
  for (const f of list) {
    const id = toId(f?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const homeId = toId(f.home?.id);
    const awayId = toId(f.away?.id);
    if (homeId && f.home?.name) teams.set(homeId, f.home.name);
    if (awayId && f.away?.name) teams.set(awayId, f.away.name);
    const [hs, as] = parseScore(f.status?.scoreStr);
    const status = f.status?.cancelled
      ? "cancelled"
      : f.status?.finished
        ? "FT"
        : f.status?.started
          ? "live"
          : "NS";
    try {
      upsertMatch({
        id,
        league_id: leagueId,
        utc_time: f.status?.utcTime ?? null,
        home_id: homeId,
        away_id: awayId,
        home_score: hs,
        away_score: as,
        status,
        round: f.round != null ? String(f.round) : null,
      });
      matches++;
    } catch {
      /* 单场坏数据不影响整批 */
    }
  }

  let teamCount = 0;
  for (const [id, name] of teams) {
    try {
      upsertTeam({ id, name, zh_name: zhTeam(name), league_id: leagueId });
      teamCount++;
    } catch {
      /* ignore */
    }
  }

  return { leagues: 0, teams: teamCount, players: 0, matches };
}
