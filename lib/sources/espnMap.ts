/**
 * ESPN → fotmob 同构 payload 映射（`data/leagues` / `data/teams` / `data/playerData` 兜底）。
 *
 * 这里是 BFF 的第三层兜底（fotmob → ESPN → local）里 ESPN 那一层的「翻译层」：
 * - `espnLeagueFallback`：本地 leagues.name → ESPN 联赛 → standings → `LeaguePayload`
 * - `espnTeamFallback`：本地 teams 名 → ESPN 球队 → roster/schedule → `TeamPayloadData`
 * - `espnPlayerFallback`：本地 players 名 → ESPN 球员 → `PlayerDataExt`
 *
 * 设计原则：
 * - 只输出消费端真正渲染的字段；映射不出来宁可 throw（路由回 502、页面走降级），
 *   不返回空表 / 假数据。
 * - fotmob id 与 ESPN id 是两套 id：能经本地库（teams/players 表）反查到的用正 id，
 *   查不到用负号 ESPN id，保证链接至少不会指向错误的正 id 球队。
 * - 联赛/球队解析结果模块级缓存，避免每个请求都查库 + 拉 220 个联赛的 dropdown。
 */

import type { PlayerDataExt } from "@/components/player/types";
import type { SquadMember, TeamFixtureItem, TeamPayloadData } from "@/components/team/types";
import { getDb } from "@/lib/db";
import type { LeaguePayload, LeagueTableBlock, LeagueTableRow } from "@/lib/leagueTypes";
import {
  espnAthlete,
  espnIdFromUid,
  espnLeagueById,
  espnLeagueTeams,
  espnSearch,
  espnStandingsGroups,
  espnTeamDetail,
  espnTeamRoster,
  espnTeamSchedule,
  fotmobTeamIdByName,
  normName,
  resolveEspnLeague,
  type EspnAthlete,
  type EspnLeagueTeam,
  type EspnRosterAthlete,
  type EspnScheduleEvent,
  type EspnSearchHit,
  type EspnStandingRow,
} from "@/lib/sources/espn";

/* ------------------------------- 本地库读取 ------------------------------- */

interface LocalLeagueRow {
  id: number;
  name: string;
  ccode: string | null;
  season: string | null;
}

interface LocalTeamRow {
  id: number;
  name: string;
  zh_name: string | null;
  league_id: number | null;
}

interface LocalPlayerRow {
  id: number;
  name: string;
  team_id: number | null;
}

function dbGet<T>(sql: string, ...params: (string | number)[]): T | null {
  try {
    return (getDb().prepare(sql).get(...params) as T | undefined) ?? null;
  } catch {
    return null;
  }
}

function dbAll<T>(sql: string, ...params: (string | number)[]): T[] {
  try {
    return getDb().prepare(sql).all(...params) as T[];
  } catch {
    return [];
  }
}

/* ------------------------------- 工具函数 ------------------------------- */

const HIT_TTL = 6 * 3600_000;
const MISS_TTL = 10 * 60_000;
const PLAYERS_TTL = 10 * 60_000;

interface Cached<T> {
  at: number;
  value: T;
}

function cached<T>(store: Map<number, Cached<T>>, key: number, ttl: number): T | undefined {
  const hit = store.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > (hit.value === null ? MISS_TTL : ttl)) {
    store.delete(key);
    return undefined;
  }
  return hit.value;
}

/** 两个名字的相似度（都是 normName 之后的比较）。 */
function nameScore(a: string, b: string): number {
  const na = normName(a);
  const nb = normName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  const ta = new Set(na.split(" "));
  const tb = new Set(nb.split(" "));
  const aSub = [...ta].every((w) => tb.has(w));
  const bSub = [...tb].every((w) => ta.has(w));
  if (aSub || bSub) return 85;
  if (na.includes(nb) || nb.includes(na)) return 80;
  return 0;
}

function isWomenTeam(candidate: { subtitle?: string; description?: string }): boolean {
  return /wom[ae]n/i.test(`${candidate.subtitle ?? ""} ${candidate.description ?? ""}`);
}

function parseSeasonYear(season?: string | null): number | null {
  const m = /\b(19|20)(\d{2})\b/.exec(season ?? "");
  if (!m) return null;
  const y = Number(`${m[1]}${m[2]}`);
  return Number.isFinite(y) ? y : null;
}

/** ESPN 的赛季年份是跨年赛季的起始年（2026 → 2026/27）；6 月前算上一年。 */
function currentSeasonYear(): number {
  const now = new Date();
  const y = now.getUTCFullYear();
  return now.getUTCMonth() >= 6 ? y : y - 1;
}

/* ------------------------------- 联赛积分榜 ------------------------------- */

interface LeagueTarget {
  slug: string;
  /** payload 里展示的联赛名：优先本地中文可翻译名 */
  name: string;
  ccode: string | null;
  localSeason: string | null;
}

const leagueTargetCache = new Map<number, Cached<LeagueTarget | null>>();

async function leagueTarget(id: number): Promise<LeagueTarget | null> {
  const hit = cached(leagueTargetCache, id, HIT_TTL);
  if (hit !== undefined) return hit;

  let target: LeagueTarget | null = null;
  if (id < 0) {
    // 负 id 约定：-ESPN联赛id（ESPN 直接可达的联赛，如 -700 英超）
    const league = await espnLeagueById(-id);
    if (league?.slug) {
      target = {
        slug: league.slug,
        name: league.name ?? league.slug,
        ccode: null,
        localSeason: null,
      };
    }
  } else {
    const local = dbGet<LocalLeagueRow>(
      "SELECT id, name, ccode, season FROM leagues WHERE id = ?",
      id,
    );
    if (local) {
      const league = await resolveEspnLeague(local.name, local.ccode);
      if (league?.slug) {
        target = {
          slug: league.slug,
          name: local.name,
          ccode: local.ccode,
          localSeason: local.season,
        };
      }
    }
  }
  leagueTargetCache.set(id, { at: Date.now(), value: target });
  return target;
}

const slugLeagueCache = new Map<string, Cached<LocalLeagueRow | null>>();

/** ESPN 联赛 slug → 本地 leagues 行（用于把英文联赛名换成可中文翻译的本地名）。 */
async function localLeagueBySlug(slug: string): Promise<LocalLeagueRow | null> {
  const cachedRow = slugLeagueCache.get(slug);
  if (cachedRow && Date.now() - cachedRow.at < (cachedRow.value === null ? MISS_TTL : HIT_TTL)) {
    return cachedRow.value;
  }
  let found: LocalLeagueRow | null = null;
  for (const row of dbAll<LocalLeagueRow>("SELECT id, name, ccode, season FROM leagues")) {
    const lg = await resolveEspnLeague(row.name, row.ccode);
    if (lg?.slug === slug) {
      found = row;
      break;
    }
  }
  slugLeagueCache.set(slug, { at: Date.now(), value: found });
  return found;
}

function toLeagueRow(row: EspnStandingRow): LeagueTableRow {
  return {
    id: row.id,
    name: row.name,
    shortName: row.shortName,
    idx: row.idx,
    played: row.played,
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
    scoresStr: row.scoresStr,
    goalConDiff: row.goalConDiff,
    pts: row.pts,
    qualColor: row.qualColor ?? undefined,
    deduction: row.deduction,
  };
}

type GroupedTableData = LeagueTableBlock["data"] & {
  tables?: { leagueName?: string; table: Record<string, LeagueTableRow[]> }[];
};

/** `data/leagues?id=<fotmobLeagueId>` 的 ESPN 兜底。 */
export async function espnLeagueFallback(
  idRaw: string,
  seasonRaw?: string | null,
): Promise<LeaguePayload> {
  const id = Number.parseInt(idRaw, 10);
  if (!Number.isFinite(id) || id === 0) throw new Error(`ESPN 兜底：非法联赛 id「${idRaw}」`);

  const target = await leagueTarget(id);
  if (!target) throw new Error(`ESPN 兜底：联赛 ${idRaw} 没有可用的 ESPN 映射`);

  const requestedYear = parseSeasonYear(seasonRaw);
  const seasonYear = requestedYear ?? parseSeasonYear(target.localSeason) ?? currentSeasonYear();
  const selectedSeason =
    (seasonRaw ?? "").trim() || target.localSeason || `${seasonYear}/${seasonYear + 1}`;

  const groups = (await espnStandingsGroups(target.slug, seasonYear)).filter(
    (g) => g.rows.length > 0,
  );
  if (groups.length === 0) {
    throw new Error(`ESPN 兜底：${target.slug} 赛季 ${seasonYear} 积分榜为空`);
  }

  const data: GroupedTableData = {
    leagueId: id,
    leagueName: target.name,
    ccode: target.ccode ?? undefined,
    table: groups.length === 1 ? { all: groups[0].rows.map(toLeagueRow) } : { all: [] },
    selectedSeason,
    isCurrentSeason: true,
  };
  if (groups.length > 1) {
    data.tables = groups.map((g) => ({
      leagueName: g.name ?? target.name,
      table: { all: g.rows.map(toLeagueRow) },
    }));
  }

  const payload: LeaguePayload = {
    details: {
      id,
      type: "league",
      name: target.name,
      selectedSeason,
      latestSeason: target.localSeason ?? selectedSeason,
      shortName: target.name,
      country: target.ccode ?? undefined,
      isCurrentSeason: true,
    },
    table: [{ data }],
    allAvailableSeasons: selectedSeason ? [selectedSeason] : [],
  };
  return payload;
}

/* --------------------------------- 球队页 --------------------------------- */

interface TeamTarget {
  espnId: string;
  slug: string;
  localLeagueId: number | null;
  localLeagueName: string | null;
  /** 本地 teams.league_id 对应的 ESPN slug（可能是杯赛/为空），用于判断主联赛是否可信 */
  localLeagueSlug: string | null;
}

const teamTargetCache = new Map<number, Cached<TeamTarget | null>>();

function bestTeamMatch(candidates: EspnLeagueTeam[], localName: string): EspnLeagueTeam | null {
  let best: EspnLeagueTeam | null = null;
  let bestScore = 0;
  for (const c of candidates) {
    const s = nameScore(c.name, localName);
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }
  return bestScore >= 80 ? best : null;
}

function bestSearchTeam(
  hits: EspnSearchHit[],
  localName: string,
  slug: string | null,
): EspnSearchHit | null {
  let best: EspnSearchHit | null = null;
  let bestScore = 0;
  for (const hit of hits) {
    if (hit.type && hit.type !== "team") continue;
    if (isWomenTeam(hit)) continue;
    let s = nameScore(hit.displayName ?? "", localName);
    if (s === 0) continue;
    if (slug && hit.defaultLeagueSlug === slug) s += 20;
    if (s > bestScore) {
      bestScore = s;
      best = hit;
    }
  }
  return bestScore >= 95 ? best : null;
}

async function teamTarget(id: number): Promise<TeamTarget | null> {
  const hit = cached(teamTargetCache, id, HIT_TTL);
  if (hit !== undefined) return hit;

  let target: TeamTarget | null = null;
  if (id < 0) {
    // 负 id 约定：-ESPN球队id（ESPN 详情自带所属联赛 slug）
    const detail = await espnTeamDetail(-id);
    if (detail?.leagueSlug) {
      target = {
        espnId: detail.id,
        slug: detail.leagueSlug,
        localLeagueId: null,
        localLeagueName: null,
        localLeagueSlug: null,
      };
    }
  } else {
    const local = dbGet<LocalTeamRow>(
      "SELECT id, name, zh_name, league_id FROM teams WHERE id = ?",
      id,
    );
    if (local) {
      const localLeague = local.league_id
        ? dbGet<LocalLeagueRow>(
            "SELECT id, name, ccode, season FROM leagues WHERE id = ?",
            local.league_id,
          )
        : null;
      const localNames = [local.name, local.zh_name ?? ""].filter(Boolean);

      let espnId: string | null = null;
      let leagueSlug: string | null = null;
      const espnLeague = localLeague
        ? await resolveEspnLeague(localLeague.name, localLeague.ccode)
        : null;
      if (espnLeague?.slug) {
        const candidates = await espnLeagueTeams(espnLeague.slug).catch(() => []);
        let best: EspnLeagueTeam | null = null;
        let bestScore = 0;
        for (const c of candidates) {
          for (const ln of localNames) {
            const s = nameScore(c.name, ln);
            if (s > bestScore) {
              bestScore = s;
              best = c;
            }
          }
        }
        if (best && bestScore >= 80) {
          espnId = best.id;
          leagueSlug = espnLeague.slug;
        }
      }

      if (!espnId) {
        const hits = await espnSearch(local.name).catch(() => []);
        const found = bestSearchTeam(hits, local.name, espnLeague?.slug ?? null);
        const foundId = espnIdFromUid(found?.uid);
        if (found && foundId) {
          espnId = String(foundId);
          leagueSlug = found.defaultLeagueSlug ?? null;
        }
      }

      if (espnId) {
        const detail = await espnTeamDetail(espnId);
        const slug = detail?.leagueSlug ?? leagueSlug;
        if (slug) {
          target = {
            espnId,
            slug,
            localLeagueId: localLeague?.id ?? null,
            localLeagueName: localLeague?.name ?? null,
            localLeagueSlug: espnLeague?.slug ?? null,
          };
        }
      }
    }
  }
  teamTargetCache.set(id, { at: Date.now(), value: target });
  return target;
}

const playersByTeamCache = new Map<number, Cached<Map<string, number>>>();

/** 本地 players 表：队内球员名 → fotmob 球员 id（给阵容行用正 id）。 */
function playersByTeam(teamId: number): Map<string, number> {
  const hit = playersByTeamCache.get(teamId);
  if (hit && Date.now() - hit.at < PLAYERS_TTL) return hit.value;
  const map = new Map<string, number>();
  for (const row of dbAll<{ id: number; name: string }>(
    "SELECT id, name FROM players WHERE team_id = ?",
    teamId,
  )) {
    const k = normName(row.name);
    if (k && !map.has(k)) map.set(k, row.id);
  }
  playersByTeamCache.set(teamId, { at: Date.now(), value: map });
  return map;
}

function countryCodeOf(p: {
  citizenshipCountry?: { abbreviation?: string };
  flag?: { href?: string };
}): string | undefined {
  const abbr = p.citizenshipCountry?.abbreviation?.trim();
  if (abbr) return abbr.toUpperCase();
  const m = /\/countries\/\d+\/([a-z]{2,4})\.png/i.exec(p.flag?.href ?? "");
  return m ? m[1].toUpperCase() : undefined;
}

function rosterStat(a: EspnRosterAthlete, category: string, key: string): number | undefined {
  const groups = a.statistics?.splits?.categories ?? [];
  const stat = groups.find((g) => g.name === category)?.stats?.find((s) => s.name === key);
  if (!stat) return undefined;
  if (typeof stat.value === "number") return stat.value;
  const n = Number(stat.displayValue);
  return Number.isFinite(n) ? n : undefined;
}

function toSquadMember(
  a: EspnRosterAthlete,
  groupKey: string,
  players: Map<string, number>,
): SquadMember {
  const espnId = Number(a.id);
  const localId =
    players.get(normName(a.displayName)) ??
    players.get(normName(a.fullName ?? "")) ??
    null;
  const memberId = localId ?? (Number.isFinite(espnId) && espnId > 0 ? -espnId : -1);
  const jersey = Number(a.jersey);
  const displayName =
    a.displayName || [a.firstName, a.lastName].filter(Boolean).join(" ") || "Unknown";
  const heightIn = Number(a.height);

  return {
    id: memberId,
    name: displayName,
    shirtNumber:
      Number.isInteger(jersey) && jersey > 0 && jersey < 100 ? jersey : undefined,
    ccode: countryCodeOf(a),
    role: {
      key: groupKey,
      fallback: a.position?.displayName ?? a.position?.name ?? null,
    },
    injury: a.injuries && a.injuries.length > 0 ? "伤" : undefined,
    goals: rosterStat(a, "offensive", "totalGoals"),
    assists: rosterStat(a, "offensive", "goalAssists"),
    positionIdsDesc: a.position?.displayName ?? a.position?.name,
    height: Number.isFinite(heightIn) && heightIn > 0 ? Math.round(heightIn * 2.54) : undefined,
    age: a.age,
  };
}

function fixtureFromSchedule(
  ev: EspnScheduleEvent,
  leagueId: number | null,
  leagueName: string | null,
): TeamFixtureItem {
  const side = (s: EspnScheduleEvent["home"]): TeamFixtureItem["home"] => {
    const espnId = Number(s.id);
    const mapped = fotmobTeamIdByName(s.name);
    const id = mapped ?? (Number.isFinite(espnId) && espnId > 0 ? -espnId : -1);
    return { id, name: s.name, score: s.score };
  };
  return {
    id: Number.isFinite(Number(ev.id)) ? -Number(ev.id) : ev.id,
    home: side(ev.home),
    away: side(ev.away),
    status: {
      utcTime: ev.date,
      started: ev.started,
      finished: ev.finished,
      scoreStr: ev.scoreStr,
    },
    tournament: {
      name: leagueName ?? undefined,
      leagueId: leagueId ?? undefined,
    },
  };
}

/** `data/teams?id=<fotmobTeamId>` 的 ESPN 兜底。 */
export async function espnTeamFallback(idRaw: string): Promise<TeamPayloadData> {
  const id = Number.parseInt(idRaw, 10);
  if (!Number.isFinite(id) || id === 0) throw new Error(`ESPN 兜底：非法球队 id「${idRaw}」`);

  const target = await teamTarget(id);
  if (!target) throw new Error(`ESPN 兜底：球队 ${idRaw} 没有可用的 ESPN 映射`);

  const [detail, roster, schedule] = await Promise.all([
    espnTeamDetail(target.espnId),
    espnTeamRoster(target.slug, target.espnId),
    espnTeamSchedule(target.slug, target.espnId).catch(() => []),
  ]);
  if (!detail) throw new Error(`ESPN 兜底：ESPN 球队 ${target.espnId} 详情为空`);
  if (roster.athletes.length === 0) {
    throw new Error(`ESPN 兜底：ESPN 球队 ${target.espnId} 名单为空`);
  }

  const mappedTeamId = fotmobTeamIdByName(detail.displayName);
  const detailsId = id > 0 ? id : (mappedTeamId ?? id);
  // 本地 teams.league_id 可能被最近一场杯赛覆盖（如 Arsenal 被写成 EFL Cup），
  // 只有它解析出的 ESPN slug 与球队详情里的 defaultLeague 一致时才作为主联赛。
  const trustLocalLeague =
    target.localLeagueSlug !== null && target.localLeagueSlug === detail.leagueSlug;
  const leagueBySlug = detail.leagueSlug
    ? await localLeagueBySlug(detail.leagueSlug).catch(() => null)
    : null;
  const primaryLeagueId = trustLocalLeague
    ? (target.localLeagueId ?? undefined)
    : (leagueBySlug?.id ?? undefined);
  const primaryLeagueName = trustLocalLeague
    ? (target.localLeagueName ?? detail.leagueName)
    : (leagueBySlug?.name ?? detail.leagueName ?? target.localLeagueName ?? undefined);
  const players = detailsId > 0 ? playersByTeam(detailsId) : new Map<string, number>();

  const buckets: Record<string, SquadMember[]> = {
    coach: [],
    keepers: [],
    defenders: [],
    midfielders: [],
    attackers: [],
  };
  roster.coaches.forEach((c, i) => {
    const name =
      c.displayName?.trim() ||
      [c.firstName, c.lastName].filter(Boolean).join(" ").trim() ||
      "主教练";
    const coachId = Number(c.id);
    buckets.coach.push({
      id: Number.isFinite(coachId) && coachId > 0 ? -coachId : -(i + 1),
      name,
      role: { key: "coach", fallback: "Coach" },
    });
  });
  for (const a of roster.athletes) {
    const abbr = (a.position?.abbreviation ?? "").toUpperCase();
    const key =
      abbr === "G"
        ? "keepers"
        : abbr === "D"
          ? "defenders"
          : abbr === "M"
            ? "midfielders"
            : abbr === "F"
              ? "attackers"
              : "midfielders";
    buckets[key].push(toSquadMember(a, key, players));
  }
  const squad = ["coach", "keepers", "defenders", "midfielders", "attackers"]
    .map((title) => ({ title, members: buckets[title] }))
    .filter((g) => g.members.length > 0);

  const payload: TeamPayloadData = {
    details: {
      id: detailsId,
      name: detail.displayName,
      shortName: detail.abbreviation,
      country: detail.venue?.address?.country,
      isNationalTeam: detail.isNational ?? false,
      primaryLeagueId,
      primaryLeagueName,
      leagueName: primaryLeagueName,
      teamColor: detail.color,
    },
    squad: { squad },
    fixtures: {
      allFixtures: schedule.map((ev) =>
        fixtureFromSchedule(ev, primaryLeagueId ?? null, primaryLeagueName ?? null),
      ),
    },
  };
  return payload;
}

/* --------------------------------- 球员页 --------------------------------- */

const playerTargetCache = new Map<number, Cached<string | null>>();

function playerHitScore(hit: EspnSearchHit, localName: string, teamName: string | null): number {
  let s = nameScore(hit.displayName ?? "", localName);
  if (s === 0) return 0;
  if (teamName && hit.subtitle && nameScore(hit.subtitle, teamName) >= 80) s += 20;
  return s;
}

/** 正 id 的球员：本地 players 表 → 所属球队 → ESPN roster 名字匹配 → ESPN 详情。 */
async function resolvePlayerEspnId(id: number): Promise<string | null> {
  const cachedValue = cached(playerTargetCache, id, HIT_TTL);
  if (cachedValue !== undefined) return cachedValue;

  let espnId: string | null = null;
  const local = dbGet<LocalPlayerRow>("SELECT id, name, team_id FROM players WHERE id = ?", id);
  if (local) {
    const target = local.team_id ? await teamTarget(local.team_id) : null;
    if (target) {
      const roster = await espnTeamRoster(target.slug, target.espnId).catch(() => null);
      if (roster) {
        let best: EspnRosterAthlete | null = null;
        let bestScore = 0;
        for (const a of roster.athletes) {
          const s = Math.max(nameScore(a.displayName, local.name), nameScore(a.fullName ?? "", local.name));
          if (s > bestScore) {
            bestScore = s;
            best = a;
          }
        }
        if (best && bestScore >= 85) espnId = best.id;
      }
    }
    if (!espnId) {
      const teamName = local.team_id
        ? (dbGet<{ name: string }>("SELECT name FROM teams WHERE id = ?", local.team_id)?.name ?? null)
        : null;
      const hits = (await espnSearch(local.name).catch(() => [])).filter(
        (h) => h.type === "player" && !isWomenTeam(h),
      );
      let best: EspnSearchHit | null = null;
      let bestScore = 0;
      for (const hit of hits) {
        const s = playerHitScore(hit, local.name, teamName);
        if (s > bestScore) {
          bestScore = s;
          best = hit;
        }
      }
      const hitId = best && bestScore >= 95 ? espnIdFromUid(best.uid) : null;
      if (hitId) espnId = String(hitId);
    }
  }
  playerTargetCache.set(id, { at: Date.now(), value: espnId });
  return espnId;
}

/** `data/playerData?id=<fotmobPlayerId>` 的 ESPN 兜底。 */
export async function espnPlayerFallback(idRaw: string): Promise<PlayerDataExt> {
  const id = Number.parseInt(idRaw, 10);
  if (!Number.isFinite(id) || id === 0) throw new Error(`ESPN 兜底：非法球员 id「${idRaw}」`);

  let athlete: EspnAthlete | null = null;
  if (id < 0) {
    // 负 id 约定：-ESPN球员id
    athlete = await espnAthlete(-id);
  } else {
    const espnId = await resolvePlayerEspnId(id);
    if (espnId) athlete = await espnAthlete(espnId);
  }
  if (!athlete) throw new Error(`ESPN 兜底：球员 ${idRaw} 没有可用的 ESPN 映射`);

  const statValue = (name: string): number | undefined => {
    const stat = athlete?.stats.find((s) => s.name === name);
    if (!stat) return undefined;
    if (typeof stat.value === "number") return stat.value;
    const n = Number(stat.displayValue);
    return Number.isFinite(n) ? n : undefined;
  };

  const keyStats: { localizedTitleId?: string; title?: string; value?: number | string }[] = [];
  const goals = statValue("totalGoals");
  const assists = statValue("goalAssists");
  const appearances = statValue("appearances") ?? statValue("starts");
  if (appearances !== undefined) {
    keyStats.push({ localizedTitleId: "matches_uppercase", title: "Appearances", value: appearances });
  }
  if (goals !== undefined) keyStats.push({ localizedTitleId: "goals", title: "Goals", value: goals });
  if (assists !== undefined) {
    keyStats.push({ localizedTitleId: "assists", title: "Assists", value: assists });
  }
  const yellow = statValue("yellowCards");
  const red = statValue("redCards");
  if (yellow !== undefined) {
    keyStats.push({ localizedTitleId: "yellow_cards", title: "Yellow cards", value: yellow });
  }
  if (red !== undefined) {
    keyStats.push({ localizedTitleId: "red_cards", title: "Red cards", value: red });
  }

  const info: NonNullable<PlayerDataExt["playerInformation"]> = [];
  if (athlete.age !== undefined) info.push({ title: "Age", value: { fallback: athlete.age } });
  if (athlete.displayHeight) {
    info.push({ title: "Height", value: { fallback: athlete.displayHeight } });
  }
  if (athlete.citizenship) {
    info.push({ title: "Country", value: { fallback: athlete.citizenship } });
  }
  if (athlete.jersey) info.push({ title: "Shirt", value: { fallback: athlete.jersey } });
  if (athlete.dateOfBirth) {
    info.push({ title: "Date of birth", value: { dateValue: athlete.dateOfBirth } });
  }

  const teamName = athlete.team?.displayName ?? undefined;
  const espnTeamId = Number(athlete.team?.id);
  const primaryTeamId =
    (teamName ? fotmobTeamIdByName(teamName) : null) ??
    (Number.isFinite(espnTeamId) && espnTeamId > 0 ? -espnTeamId : undefined);

  const payload: PlayerDataExt = {
    id,
    name: athlete.displayName,
    isCoach: false,
    isCaptain: false,
    ccode: countryCodeOf(athlete),
    countryName: athlete.citizenship,
    primaryTeam:
      primaryTeamId !== undefined
        ? { teamId: primaryTeamId, teamName: teamName ?? "" }
        : undefined,
    positionDescription: athlete.position
      ? {
          primaryPosition: {
            label: athlete.position.displayName ?? athlete.position.name,
            key: athlete.position.slug ?? athlete.position.abbreviation,
          },
        }
      : undefined,
    playerInformation: info,
    mainLeague: athlete.leagueName
      ? {
          season: athlete.seasonYear ? `${athlete.seasonYear}/${athlete.seasonYear + 1}` : undefined,
          leagueName: athlete.leagueName,
          stats: keyStats,
        }
      : undefined,
    firstSeasonStats: { statsSection: { items: [] } },
    recentMatches: [],
    statSeasons: [],
  };
  return payload;
}
