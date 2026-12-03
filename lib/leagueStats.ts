/**
 * 联赛「整页数据榜」的上游数据层。
 *
 * 上游：`/api/data/leagueseasondeepstats?id=<leagueId>&season=<seasonId>&type=players|teams&stat=<statName>`
 * - 不带 season 时只回默认 5 个统计项，拿全量 statsList 必须带数字 seasonId；
 * - players 行里没有 teamName，需要用 `/api/data/leagues?id=` 的积分榜补队名；
 * - teams 行的 name 就是球队名。
 *
 * 所有函数失败时返回 null（不抛错），供 API route 降级成 502。
 */

import { fm } from "@/lib/fotmob";

export type LeagueSeasonMeta = {
  seasonId: number;
  name: string;
};

export type LeagueStatDef = {
  /** URL 参数里的统计名，如 `goals`、`rating_team` */
  name: string;
  /** 英文标题，如 `Top scorer`、`FotMob rating` */
  title: string;
};

export type LeagueStatType = "players" | "teams";

export type LeagueStatRow = {
  /** 球员 id / 球队 id */
  id: number;
  /** 球员名 / 球队名（英文上游值） */
  name: string;
  teamId: number;
  /** 球员所属球队名，teams 模式下即 name */
  teamName?: string;
  /** 位置码：11 门将、30–39 后卫、60–79 中场、80+ 前锋；门将统计为 null */
  position?: number | null;
  value: number;
  rank: number;
  /** 副值（如 xA、出场次数），前端用小号灰字展示 */
  subValue?: number;
  /** 副值英文说明，来自上游 substatTitle，如 `Expected assist (xA)` */
  subTitle?: string;
  /** 主值格式：number / fraction / percent / meter / kph / currency / "" */
  format?: string;
  fractions?: number;
  subFormat?: string;
  subFractions?: number;
};

export type LeagueStatsMeta = {
  seasons: LeagueSeasonMeta[];
  playerStats: LeagueStatDef[];
  teamStats: LeagueStatDef[];
  defaultSeasonId: number;
};

const META_TTL = 30 * 60 * 1000;
const TEAM_NAME_TTL = 30 * 60 * 1000;

const metaCache = new Map<number, { expires: number; value: LeagueStatsMeta }>();
const teamNameCache = new Map<number, { expires: number; value: Map<number, string> | null }>();

/* ------------------------------- raw shapes ------------------------------ */

type RawValue = {
  value?: unknown;
  format?: unknown;
  fractions?: unknown;
};

type RawStatRow = {
  id?: unknown;
  teamId?: unknown;
  name?: unknown;
  position?: unknown;
  statValue?: RawValue | null;
  substatValue?: RawValue | null;
  rank?: unknown;
};

type RawStatsListEntry = {
  name?: unknown;
  title?: unknown;
};

type RawDeepStats = {
  statsData?: RawStatRow[] | null;
  statsList?: RawStatsListEntry[] | null;
  seasons?: { id?: unknown; name?: unknown }[] | null;
  substatTitle?: unknown;
};

type RawTeamNameRow = { id?: unknown; name?: unknown };
type RawLeagueBlock = {
  data?: {
    table?: { all?: RawTeamNameRow[] | null } | null;
    tables?: { table?: { all?: RawTeamNameRow[] | null } | null }[] | null;
  } | null;
};
type RawLeagueResponse = { table?: (RawLeagueBlock | null)[] | null };

/* -------------------------------- helpers -------------------------------- */

function num(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function cleanFormat(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function deepStatsPath(params: {
  leagueId: number;
  seasonId?: number;
  type: LeagueStatType;
  stat?: string;
}): string {
  const parts = [
    `data/leagueseasondeepstats?id=${params.leagueId}`,
    params.seasonId !== undefined ? `&season=${params.seasonId}` : "",
    `&type=${params.type}`,
    params.stat ? `&stat=${encodeURIComponent(params.stat)}` : "",
  ];
  return parts.join("");
}

function normalizeSeasons(raw: RawDeepStats["seasons"]): LeagueSeasonMeta[] {
  const out: LeagueSeasonMeta[] = [];
  for (const s of raw ?? []) {
    const seasonId = num(s?.id);
    const name = typeof s?.name === "string" ? s.name : "";
    if (seasonId === undefined || seasonId <= 0 || !name) continue;
    out.push({ seasonId, name });
  }
  return out;
}

function normalizeStatList(raw: RawStatsListEntry[] | null | undefined): LeagueStatDef[] {
  const out: LeagueStatDef[] = [];
  for (const s of raw ?? []) {
    const name = typeof s?.name === "string" ? s.name : "";
    if (!name) continue;
    out.push({ name, title: typeof s?.title === "string" && s.title ? s.title : name });
  }
  return out;
}

/* ------------------------------ team names ------------------------------- */

async function getTeamNames(leagueId: number): Promise<Map<number, string> | null> {
  const hit = teamNameCache.get(leagueId);
  if (hit && hit.expires > Date.now()) return hit.value;

  try {
    const data = await fm<RawLeagueResponse>(`data/leagues?id=${leagueId}`, { revalidate: 1800 });
    const map = new Map<number, string>();
    const addRows = (rows: RawTeamNameRow[] | null | undefined) => {
      for (const row of rows ?? []) {
        const id = num(row?.id);
        if (id === undefined || id <= 0) continue;
        if (typeof row?.name === "string" && row.name) map.set(id, row.name);
      }
    };
    for (const block of data.table ?? []) {
      addRows(block?.data?.table?.all);
      for (const group of block?.data?.tables ?? []) addRows(group?.table?.all);
    }
    const value = map.size ? map : null;
    teamNameCache.set(leagueId, { expires: Date.now() + TEAM_NAME_TTL, value });
    return value;
  } catch {
    return null;
  }
}

/* ------------------------------- public API ------------------------------ */

/** 联赛数据榜的赛季列表 + 球员/球队两个统计项清单。 */
export async function getLeagueStatsMeta(leagueId: number): Promise<LeagueStatsMeta | null> {
  const hit = metaCache.get(leagueId);
  if (hit && hit.expires > Date.now()) return hit.value;

  try {
    // 第一发不带 season：只用来拿 seasons（statsList 此时只有默认 5 项）。
    const base = await fm<RawDeepStats>(deepStatsPath({ leagueId, type: "players" }), {
      revalidate: 1800,
    });
    const seasons = normalizeSeasons(base.seasons);
    if (!seasons.length) return null;

    const seasonId = seasons[0].seasonId;
    // 带 season 再拿两个类型的全量 statsList。
    const [players, teams] = await Promise.all([
      fm<RawDeepStats>(deepStatsPath({ leagueId, seasonId, type: "players" }), {
        revalidate: 1800,
      }),
      fm<RawDeepStats>(deepStatsPath({ leagueId, seasonId, type: "teams" }), {
        revalidate: 1800,
      }),
    ]);
    const playerStats = normalizeStatList(players.statsList);
    const teamStats = normalizeStatList(teams.statsList);
    if (!playerStats.length) return null;

    const value: LeagueStatsMeta = {
      seasons,
      playerStats,
      teamStats,
      defaultSeasonId: seasonId,
    };
    metaCache.set(leagueId, { expires: Date.now() + META_TTL, value });
    return value;
  } catch {
    return null;
  }
}

/** 某个赛季、某个统计项下的完整榜单；失败返回 null。 */
export async function getLeagueStatTable(
  leagueId: number,
  seasonId: number,
  type: LeagueStatType,
  stat: string,
): Promise<LeagueStatRow[] | null> {
  try {
    const data = await fm<RawDeepStats>(deepStatsPath({ leagueId, seasonId, type, stat }), {
      revalidate: 300,
    });
    const subTitle =
      typeof data.substatTitle === "string" && data.substatTitle ? data.substatTitle : undefined;
    const rows: LeagueStatRow[] = [];
    for (const raw of data.statsData ?? []) {
      const main = raw?.statValue ?? null;
      const sub = raw?.substatValue ?? null;
      const id = num(raw?.id);
      if (id === undefined) continue;
      const mainValue = num(main?.value);
      const row: LeagueStatRow = {
        id,
        name: typeof raw?.name === "string" ? raw.name : "",
        teamId: num(raw?.teamId) ?? id,
        position: num(raw?.position) ?? null,
        value: mainValue ?? 0,
        rank: num(raw?.rank) ?? 0,
        format: cleanFormat(main?.format),
        fractions: num(main?.fractions),
        subFormat: cleanFormat(sub?.format),
        subFractions: num(sub?.fractions),
      };
      const subValue = num(sub?.value);
      if (subValue !== undefined) {
        row.subValue = subValue;
        if (subTitle) row.subTitle = subTitle;
      }
      rows.push(row);
    }

    if (type === "teams") {
      for (const row of rows) row.teamName = row.name;
    } else {
      const names = await getTeamNames(leagueId);
      if (names) {
        for (const row of rows) {
          const teamName = names.get(row.teamId);
          if (teamName) row.teamName = teamName;
        }
      }
    }
    return rows;
  } catch {
    return null;
  }
}
