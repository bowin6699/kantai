/**
 * ESPN 备用数据源适配器。
 *
 * 用途：当 fotmob 的接口挂掉（5xx / 403 / 超时）时，页面还能出比分、赛程、
 * 积分榜与新闻。产出**与 fotmob 同构**的 JSON，这样组件层一行都不用改。
 *
 * 注意两个现实约束：
 *  1. ESPN 的队名/联赛名是英文，中文化仍由 lib/zhNames.ts 负责（按名字查词典）。
 *  2. ESPN 的球队 id、比赛 id 与 fotmob 完全不同。球队能按名字匹配到我们库里的
 *     fotmob id 就用真实 id；匹配不上给负数 id（前端会退化成搜索链接，绝不会
 *     链到错误的球队）；比赛 id 用 `-espnId`，避免与 fotmob 的比赛 id 撞车。
 */

import type { FmLeagueGroup, FmMatch, FmMatchesResponse, FmTableRow, FmTeamRef } from "@/lib/fotmob";
import { getDb } from "@/lib/db";
import { zhLeague, zhTeam } from "@/lib/zhNames";

const ESPN_SITE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const ESPN_LEAGUES = "https://site.web.api.espn.com/apis/site/v2/leagues/dropdown?sport=soccer&limit=500";
const ESPN_CORE = "https://sports.core.api.espn.com/v2/sports/soccer";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/* ------------------------------- 基础请求 ------------------------------- */

async function getJson<T>(url: string, revalidate: number): Promise<T> {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json, text/plain, */*" },
    signal: AbortSignal.timeout(9000),
    next: { revalidate },
  });
  if (!res.ok) throw new Error(`ESPN ${res.status} ${url}`);
  return (await res.json()) as T;
}

/* ------------------------------ 名称归一化 ------------------------------ */

const NAME_NOISE =
  /\b(fc|cf|sc|afc|ac|as|ss|us|cd|ud|sv|fk|if|bk|sk|nk|kf|club|calcio|sporting|sports?|the)\b/g;

/** 队名归一：去重音、去标点、去 FC/CF 之类后缀，用于跨源匹配。 */
export function normName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(NAME_NOISE, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/* --------------------------- 球队 id 映射（SQLite） --------------------------- */

let teamIndex: Map<string, number> | null = null;

/**
 * ESPN 队名 → 我们的 fotmob 球队 id。
 * 索引来自本地 teams 表（5 600+ 支），只建一次；库里没有就返回 null。
 */
function teamsByNorm(): Map<string, number> {
  if (teamIndex) return teamIndex;
  const map = new Map<string, number>();
  try {
    const rows = getDb().prepare("SELECT id, name, zh_name FROM teams").all() as {
      id: number;
      name: string;
      zh_name: string | null;
    }[];
    for (const r of rows) {
      const k = normName(r.name);
      if (k && !map.has(k)) map.set(k, r.id);
      // 中文名也进索引：ESPN 偶尔给中文/日文队名，命中即用
      const kz = r.zh_name ? normName(r.zh_name) : "";
      if (kz && !map.has(kz)) map.set(kz, r.id);
    }
  } catch {
    /* 本地库不可用时退化成负数 id */
  }
  teamIndex = map;
  return map;
}

function teamRef(team: { id?: string; displayName?: string; name?: string; logo?: string }): FmTeamRef {
  const raw = team.displayName || team.name || "Unknown";
  // ESPN 队名是英文；这里就过一遍中文词典，组件层再调 zhTeam 也是幂等的。
  const name = zhTeam(raw);
  // 注意用 raw（英文）做匹配：本地 teams 表存的是上游英文名，中文名不能拿去比。
  const mapped = teamsByNorm().get(normName(raw));
  const rawId = Number(team.id ?? 0);
  const id = mapped ?? (rawId ? -rawId : -1);
  return {
    id,
    name,
    imageUrl: team.logo,
    // 没匹配上时给出搜索链接，前端优先用它，避免 /teams/-123 404
    pageUrl: mapped ? `/teams/${mapped}/overview` : `/search?q=${encodeURIComponent(raw)}`,
  };
}

/** ESPN 队名 → 本地 fotmob 球队 id（没有就 null）。 */
export function fotmobTeamIdByName(name: string): number | null {
  return teamsByNorm().get(normName(name)) ?? null;
}

/* ------------------------------- 联赛清单 ------------------------------- */

export interface EspnLeague {
  id: string;
  name?: string;
  slug?: string;
  abbreviation?: string;
  shortName?: string;
  midsizeName?: string;
}

interface LeagueIndex {
  map: Map<string, EspnLeague>;
  byName: Map<string, EspnLeague>;
  list: EspnLeague[];
}

let leagueCache: (LeagueIndex & { at: number }) | null = null;

async function espnLeagues(): Promise<LeagueIndex> {
  if (leagueCache && Date.now() - leagueCache.at < 6 * 3600_000) return leagueCache;
  const data = await getJson<{ leagues?: EspnLeague[] }>(ESPN_LEAGUES, 86_400);
  const map = new Map<string, EspnLeague>();
  const byName = new Map<string, EspnLeague>();
  const list: EspnLeague[] = [];
  for (const l of data.leagues ?? []) {
    if (!l?.id) continue;
    const key = String(l.id);
    if (map.has(key)) continue;
    map.set(key, l);
    list.push(l);
    for (const raw of [l.name, l.slug, l.abbreviation, l.shortName, l.midsizeName]) {
      if (!raw) continue;
      const k = normName(raw);
      if (k && !byName.has(k)) byName.set(k, l);
    }
  }
  leagueCache = { at: Date.now(), map, byName, list };
  return leagueCache;
}

/** 按联赛英文名找 ESPN 联赛（精确名/slug/缩写匹配）。 */
export async function espnLeagueByName(name: string): Promise<EspnLeague | null> {
  try {
    const { byName } = await espnLeagues();
    return byName.get(normName(name)) ?? null;
  } catch {
    return null;
  }
}

/** 按 ESPN 数字联赛 id 找联赛（负 id 约定：`-ESPN联赛id`）。 */
export async function espnLeagueById(id: string | number): Promise<EspnLeague | null> {
  try {
    const { map } = await espnLeagues();
    return map.get(String(id)) ?? null;
  } catch {
    return null;
  }
}

/* ------------------------ 本地联赛名 → ESPN 联赛 ------------------------ */

const CONFEDERATIONS = new Set([
  "uefa",
  "fifa",
  "concacaf",
  "conmebol",
  "caf",
  "afc",
  "ofc",
  "aff",
  "global",
  "world",
  "all",
  "ncaa",
  "asean",
]);

/**
 * 明显不是「单表联赛」的赛事（杯赛/资格赛/女足/青年队）。
 * 这类赛事没有可映射的联赛积分榜，直接放弃兜底（页面走 502 降级），不要硬凑。
 */
const NOT_A_TABLE =
  /\b(cup|trophy|copa|coupe|coppa|pokal|kupa|supercup|super cup|supercopa|supercoppa|qualif\w*|playoff\w*|play-off\w*|friendl\w*|women|womans|womens|femminile|feminine|femenil|femenina|vrouwen|kvinner|reserves?|academy|u1[5-9]|u2[0-3])\b/i;

/** 名字完全对不上的常见联赛走别名（ESPN 的命名习惯不同）。 */
const LEAGUE_ALIASES: Record<string, string> = {
  "champions league": "uefa.champions",
  "europa league": "uefa.europa",
  "conference league": "uefa.europa.conf",
  "major league soccer": "usa.1",
  mls: "usa.1",
  championship: "eng.2",
  "laliga2": "esp.2",
  "laliga 2": "esp.2",
  "liga portugal": "por.1",
  "super lig": "tur.1",
  "j league": "jpn.1",
  "a league": "aus.1",
  "liga profesional": "arg.1",
  "liga mx": "mex.1",
  "world cup": "fifa.world",
  euro: "uefa.euro",
};

function digitsOf(s: string): string[] {
  return s.match(/\d+/g) ?? [];
}

/** 本地联赛名与单个 ESPN 联赛的匹配分：精确 > 词子集 > 词重叠，再按国家码/赛事类型校正。 */
function leagueNameScore(localName: string, ccode: string, l: EspnLeague): number {
  const t = normName(localName);
  if (!t) return 0;
  const tt = new Set(t.split(" "));
  const localDigits = digitsOf(localName);
  let best = 0;
  for (const raw of [l.name, l.abbreviation, l.shortName, l.midsizeName, l.slug]) {
    if (!raw) continue;
    const v = normName(raw);
    const vt = new Set(v.split(" "));
    if (!vt.size) continue;
    // 「2. Bundesliga」不能匹到「German Bundesliga」：本地名里的数字必须出现在候选里
    if (localDigits.some((d) => !digitsOf(raw).includes(d))) continue;
    let s: number;
    if (v === t) {
      s = 100;
    } else if ([...tt].every((w) => vt.has(w))) {
      const extra = vt.size - tt.size;
      s = (tt.size >= 2 ? 78 + Math.min(tt.size * 2, 10) : 62) - 6 * Math.min(extra, 5);
    } else {
      const inter = [...tt].filter((w) => vt.has(w)).length;
      if (inter === 0) continue;
      s = Math.round(40 + (45 * inter) / Math.max(tt.size, vt.size));
    }
    if (s > best) best = s;
  }
  if (best === 0) return 0;

  const prefix = (l.slug ?? "").split(".")[0] ?? "";
  if (ccode) {
    // 有国家码时，联赛 slug 的国家前缀必须一致（ENG↔eng.1），否则视为错误候选
    if (prefix && !CONFEDERATIONS.has(prefix)) best += prefix === ccode.toLowerCase() ? 25 : -60;
    else best -= 60;
  }
  if (NOT_A_TABLE.test(`${l.name ?? ""} ${l.slug ?? ""}`)) best -= 35;
  return best;
}

const leagueResolveCache = new Map<string, { at: number; league: EspnLeague | null }>();

/**
 * 本地联赛名 + 国家码（FIFA 三字码）→ ESPN 联赛。命中唯一高置信候选才返回，否则 null。
 * 结果模块级缓存 6h，避免每次请求都给 220 个联赛打分。
 */
export async function resolveEspnLeague(
  name: string,
  ccode?: string | null,
): Promise<EspnLeague | null> {
  const cc = (ccode ?? "").trim().toUpperCase();
  const key = `${normName(name)}|${cc}`;
  const cached = leagueResolveCache.get(key);
  if (cached && Date.now() - cached.at < 6 * 3600_000) return cached.league;

  let league: EspnLeague | null = null;
  try {
    const { list } = await espnLeagues();
    // 别名优先于杯赛过滤：World Cup / EURO 这类国家队赛事名字里带 cup，但有积分榜
    const aliasSlug = LEAGUE_ALIASES[normName(name)];
    if (aliasSlug) {
      const aliased = list.find((l) => l.slug === aliasSlug) ?? null;
      const prefix = (aliased?.slug ?? "").split(".")[0] ?? "";
      if (
        aliased &&
        (!cc || cc === "INT" || !prefix || CONFEDERATIONS.has(prefix) || prefix === cc.toLowerCase())
      ) {
        league = aliased;
      }
    }
    // 杯赛/资格赛/女足/青年队没有联赛积分榜，别硬映射
    if (!league && !NOT_A_TABLE.test(name)) {
      if (cc && cc !== "INT") {
        const scored = list
          .map((l) => ({ l, s: leagueNameScore(name, cc, l) }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s);
        const best = scored[0];
        const second = scored[1]?.s ?? 0;
        if (best && best.s >= 70 && best.s - second >= 10) league = best.l;
      }
    }
  } catch {
    league = null;
  }
  leagueResolveCache.set(key, { at: Date.now(), league });
  return league;
}

/* -------------------------------- 赛程/比分 -------------------------------- */

interface EspnCompetitor {
  id?: string;
  homeAway?: string;
  winner?: boolean;
  score?: string;
  team?: { id?: string; displayName?: string; name?: string; logo?: string };
}

interface EspnEvent {
  id: string;
  uid?: string;
  date?: string;
  name?: string;
  status?: { displayClock?: string; type?: { state?: string; completed?: boolean; name?: string } };
  competitions?: {
    competitors?: EspnCompetitor[];
    status?: { displayClock?: string; type?: { state?: string; completed?: boolean; name?: string } };
    venue?: { fullName?: string };
  }[];
}

const DATE_CN = (iso: string) => iso.slice(0, 10);

function matchFromEvent(ev: EspnEvent, leagueId: number): FmMatch | null {
  const comp = ev.competitions?.[0];
  const comps = comp?.competitors ?? [];
  const home = comps.find((c) => c.homeAway === "home");
  const away = comps.find((c) => c.homeAway === "away");
  if (!home?.team || !away?.team) return null;

  const st = comp?.status?.type ?? ev.status?.type ?? {};
  const state = st.state ?? "pre";
  const name = String(st.name ?? "");
  const cancelled = /CANCEL|ABANDON/i.test(name);
  const finished = state === "post" || st.completed === true;
  const started = state === "in" || finished;

  const hs = Number(home.score ?? 0);
  const as = Number(away.score ?? 0);
  const scoreStr = started && !cancelled ? `${hs} - ${as}` : undefined;
  const clock = comp?.status?.displayClock ?? ev.status?.displayClock ?? "";

  return {
    id: -Number(ev.id),
    leagueId,
    home: { ...teamRef(home.team), score: started ? hs : undefined },
    away: { ...teamRef(away.team), score: started ? as : undefined },
    status: {
      utcTime: ev.date ?? new Date().toISOString(),
      started,
      finished,
      cancelled,
      scoreStr,
      liveTime: started && !finished ? { short: clock || "直播中" } : undefined,
      reason: cancelled ? { short: "取消", long: st.name } : undefined,
    },
    tournamentStage: undefined,
  };
}

/**
 * `data/matches?date=YYYYMMDD` 的备用实现。
 * ESPN 一次 `all/scoreboard` 就能拿到当天所有联赛（约 20–30 场/次，含欧冠、五大联赛）。
 */
export async function espnMatchesByDate(date: string): Promise<FmMatchesResponse> {
  const [raw, leagues] = await Promise.all([
    getJson<{ events?: EspnEvent[] }>(`${ESPN_SITE}/all/scoreboard?dates=${date}`, 30),
    espnLeagues().catch(() => ({
      map: new Map<string, EspnLeague>(),
      byName: new Map<string, EspnLeague>(),
      list: [] as EspnLeague[],
    })),
  ]);

  const groups = new Map<string, FmLeagueGroup>();
  for (const ev of raw.events ?? []) {
    const lid = /~l:(\d+)~/.exec(ev.uid ?? "")?.[1] ?? "0";
    const lg = leagues.map.get(lid);
    const name = lg?.name ? zhLeague(lg.name) : "其他赛事";
    const gid = lg ? -Number(lid) : 0;
    const m = matchFromEvent(ev, gid);
    if (!m) continue;
    let g = groups.get(lid);
    if (!g) {
      g = { id: gid, name, ccode: "", matches: [] };
      groups.set(lid, g);
    }
    g.matches.push(m);
  }

  const list = [...groups.values()].sort((a, b) => b.matches.length - a.matches.length);
  return {
    leagues: list,
    date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
  };
}

/* -------------------------------- 积分榜 -------------------------------- */

interface EspnStandingEntry {
  team?: { id?: string; displayName?: string; name?: string; logo?: string };
  note?: { color?: string; description?: string; rank?: number };
  stats?: { name?: string; value?: number; displayValue?: string }[];
}

function statVal(entry: EspnStandingEntry, key: string): number {
  const s = entry.stats?.find((x) => x.name === key);
  if (!s) return 0;
  return typeof s.value === "number" ? s.value : Number(s.displayValue ?? 0) || 0;
}

/** 积分榜一行（fotmob `LeagueTableRow` 的同构超集，供 `espnMap` 直接转换）。 */
export interface EspnStandingRow {
  id: number;
  name: string;
  shortName: string;
  idx: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  scoresStr: string;
  goalConDiff: number;
  pts: number;
  qualColor?: string | null;
  noteDescription?: string | null;
  deduction?: number | null;
  teamId: number;
}

export interface EspnStandingGroup {
  name?: string;
  rows: EspnStandingRow[];
}

/**
 * 联赛积分榜兜底（支持分组 / 指定赛季）。ESPN 的 standings 是 `children[]` 结构，
 * 每个 child 一组表（总表、分组、分区……）。
 */
export async function espnStandingsGroups(
  slug: string,
  seasonYear?: number,
): Promise<EspnStandingGroup[]> {
  const qs = seasonYear ? `?season=${seasonYear}` : "";
  const data = await getJson<{
    children?: { name?: string; standings?: { entries?: EspnStandingEntry[] } }[];
    standings?: { entries?: EspnStandingEntry[] };
  }>(`https://site.api.espn.com/apis/v2/sports/soccer/${slug}/standings${qs}`, 300);

  const children =
    data.children && data.children.length > 0 ? data.children : [{ standings: data.standings }];

  const groups: EspnStandingGroup[] = [];
  for (const child of children) {
    const entries = child.standings?.entries ?? [];
    if (!entries.length) continue;
    const rows = entries.map((e) => {
      const gp = statVal(e, "gamesPlayed");
      const w = statVal(e, "wins");
      const d = statVal(e, "ties");
      const l = statVal(e, "losses");
      const gf = statVal(e, "pointsFor") || statVal(e, "goalsFor");
      const ga = statVal(e, "pointsAgainst") || statVal(e, "goalsAgainst");
      const pts = statVal(e, "points");
      const deduction = statVal(e, "deductions");
      const ref = teamRef(e.team ?? {});
      return {
        id: ref.id,
        name: ref.name,
        shortName: ref.name,
        idx: 0,
        played: gp,
        wins: w,
        draws: d,
        losses: l,
        scoresStr: `${gf}-${ga}`,
        goalConDiff: gf - ga,
        pts,
        qualColor: e.note?.color ?? null,
        noteDescription: e.note?.description ?? null,
        deduction: deduction !== 0 ? deduction : null,
        teamId: ref.id,
      };
    });
    // ESPN 已按官方顺序给出，但个别联赛会按分区排；统一按积分/净胜球排一次再重排 idx
    rows.sort((a, b) => b.pts - a.pts || b.goalConDiff - a.goalConDiff);
    rows.forEach((r, i) => {
      r.idx = i + 1;
    });
    groups.push({ name: child.name, rows });
  }
  return groups;
}

/** 兼容旧调用：只取第一组，转 `FmTableRow`。 */
export async function espnStandings(slug: string): Promise<FmTableRow[]> {
  const [group] = await espnStandingsGroups(slug);
  return (group?.rows ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    shortName: r.shortName,
    idx: r.idx,
    played: r.played,
    wins: r.wins,
    draws: r.draws,
    losses: r.losses,
    scoresStr: r.scoresStr,
    goalConDiff: r.goalConDiff,
    pts: r.pts,
    qualified: r.noteDescription,
    deduction: r.deduction,
    teamId: r.teamId,
  }));
}

/* ----------------------------- 球队 / 球员 ----------------------------- */

const ESPN_COMMON = "https://site.api.espn.com/apis/common/v3/sports/soccer";
const ESPN_SEARCH = "https://site.web.api.espn.com/apis/search/v2";

interface RawTeamLink {
  href?: string;
}

interface RawDefaultLeague {
  id?: string;
  name?: string;
  abbreviation?: string;
  shortName?: string;
  midsizeName?: string;
  slug?: string;
  links?: RawTeamLink[];
}

function leagueSlugOf(lg?: RawDefaultLeague): string | undefined {
  if (!lg) return undefined;
  const mid = lg.midsizeName?.trim().toLowerCase();
  if (mid && /^[a-z0-9][a-z0-9.]*\.[a-z0-9][a-z0-9.]*$/.test(mid)) return mid;
  for (const l of lg.links ?? []) {
    const m = /\/_\/name\/([a-z0-9.]+)/i.exec(l.href ?? "");
    if (m) return m[1].toLowerCase();
  }
  return lg.slug;
}

export interface EspnTeamDetail {
  id: string;
  displayName: string;
  abbreviation?: string;
  color?: string;
  logo?: string;
  isNational?: boolean;
  venue?: { fullName?: string; address?: { city?: string; country?: string } };
  leagueSlug?: string;
  leagueName?: string;
}

/** `site.api.../soccer/teams/{id}`：球队详情，`defaultLeague` 给出它所属联赛的 slug。 */
export async function espnTeamDetail(teamId: string | number): Promise<EspnTeamDetail | null> {
  try {
    const data = await getJson<{
      team?: {
        id?: string;
        displayName?: string;
        abbreviation?: string;
        color?: string;
        logos?: { href?: string }[];
        isNational?: boolean;
        venue?: { fullName?: string; address?: { city?: string; country?: string } };
        defaultLeague?: RawDefaultLeague;
      };
    }>(`${ESPN_SITE}/teams/${teamId}`, 6 * 3600);
    const t = data.team;
    if (!t?.id) return null;
    return {
      id: t.id,
      displayName: t.displayName ?? t.id,
      abbreviation: t.abbreviation,
      color: t.color,
      logo: t.logos?.[0]?.href,
      isNational: t.isNational,
      venue: t.venue,
      leagueSlug: leagueSlugOf(t.defaultLeague),
      leagueName: t.defaultLeague?.name,
    };
  } catch {
    return null;
  }
}

export interface EspnLeagueTeam {
  id: string;
  name: string;
  abbreviation?: string;
}

/** 某联赛下的球队清单（`.../{slug}/teams`），用于本地队名 → ESPN 队 id。 */
export async function espnLeagueTeams(slug: string): Promise<EspnLeagueTeam[]> {
  const data = await getJson<{
    sports?: {
      leagues?: {
        teams?: {
          team?: { id?: string; displayName?: string; name?: string; abbreviation?: string };
        }[];
      }[];
    }[];
  }>(`${ESPN_SITE}/${slug}/teams`, 6 * 3600);
  const out: EspnLeagueTeam[] = [];
  for (const sport of data.sports ?? []) {
    for (const league of sport.leagues ?? []) {
      for (const item of league.teams ?? []) {
        const t = item.team;
        if (!t?.id) continue;
        out.push({ id: t.id, name: t.displayName ?? t.name ?? t.id, abbreviation: t.abbreviation });
      }
    }
  }
  return out;
}

export interface EspnRosterStat {
  name?: string;
  value?: number;
  displayValue?: string;
}

export interface EspnRosterCategory {
  name?: string;
  stats?: EspnRosterStat[];
}

export interface EspnRosterAthlete {
  id: string;
  displayName: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  jersey?: string;
  position?: { name?: string; displayName?: string; abbreviation?: string; slug?: string };
  age?: number;
  height?: number;
  weight?: number;
  displayHeight?: string;
  displayWeight?: string;
  dateOfBirth?: string;
  citizenship?: string;
  citizenshipCountry?: { abbreviation?: string };
  flag?: { href?: string; alt?: string };
  injuries?: unknown[];
  statistics?: { splits?: { categories?: EspnRosterCategory[] } };
}

export interface EspnRosterCoach {
  id?: string;
  firstName?: string;
  lastName?: string;
  displayName?: string;
}

export interface EspnTeamRoster {
  seasonYear?: number;
  athletes: EspnRosterAthlete[];
  coaches: EspnRosterCoach[];
  team: { id: string; displayName: string; abbreviation?: string; isNational?: boolean };
}

/** 球队名单（含教练），`data/teams` 兜底用。 */
export async function espnTeamRoster(
  slug: string,
  teamId: string | number,
): Promise<EspnTeamRoster> {
  const data = await getJson<{
    season?: { year?: number };
    athletes?: EspnRosterAthlete[];
    coach?: EspnRosterCoach[];
    team?: { id?: string; displayName?: string; abbreviation?: string; isNational?: boolean };
  }>(`${ESPN_SITE}/${slug}/teams/${teamId}/roster`, 6 * 3600);
  return {
    seasonYear: data.season?.year,
    athletes: data.athletes ?? [],
    coaches: data.coach ?? [],
    team: {
      id: data.team?.id ?? String(teamId),
      displayName: data.team?.displayName ?? "",
      abbreviation: data.team?.abbreviation,
      isNational: data.team?.isNational,
    },
  };
}

export interface EspnScheduleEvent {
  id: string;
  date: string;
  home: { id?: string; name: string; score?: number };
  away: { id?: string; name: string; score?: number };
  started: boolean;
  finished: boolean;
  scoreStr?: string;
}

interface RawScheduleCompetitor {
  id?: string;
  homeAway?: string;
  team?: { id?: string; displayName?: string; name?: string };
  score?: { value?: number; displayValue?: string };
}

interface RawScheduleEvent {
  id?: string;
  date?: string;
  status?: { type?: { state?: string; completed?: boolean } };
  competitions?: {
    date?: string;
    status?: { displayClock?: string; type?: { name?: string; state?: string; completed?: boolean } };
    competitors?: RawScheduleCompetitor[];
  }[];
}

/** 球队赛程（不传赛季则取 ESPN 当前赛季），`data/teams` 兜底用。 */
export async function espnTeamSchedule(
  slug: string,
  teamId: string | number,
  seasonYear?: number,
): Promise<EspnScheduleEvent[]> {
  const qs = seasonYear ? `?season=${seasonYear}` : "";
  const data = await getJson<{ events?: RawScheduleEvent[] }>(
    `${ESPN_SITE}/${slug}/teams/${teamId}/schedule${qs}`,
    600,
  );
  const out: EspnScheduleEvent[] = [];
  for (const ev of data.events ?? []) {
    const comp = ev.competitions?.[0];
    const competitors = comp?.competitors ?? [];
    const home = competitors.find((c) => c.homeAway === "home");
    const away = competitors.find((c) => c.homeAway === "away");
    const date = comp?.date ?? ev.date;
    if (!ev.id || !date || !home?.team || !away?.team) continue;
    const state =
      comp?.status?.type?.state ?? ev.status?.type?.state ?? "pre";
    const finished = comp?.status?.type?.completed ?? state === "post";
    const started = state === "in" || finished;
    const hs = home.score?.value;
    const as = away.score?.value;
    out.push({
      id: ev.id,
      date,
      home: { id: home.team.id, name: home.team.displayName ?? home.team.name ?? "", score: hs },
      away: { id: away.team.id, name: away.team.displayName ?? away.team.name ?? "", score: as },
      started,
      finished,
      scoreStr:
        started && typeof hs === "number" && typeof as === "number" ? `${hs} - ${as}` : undefined,
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

export interface EspnAthleteStat {
  name?: string;
  value?: number;
  displayValue?: string;
}

export interface EspnAthlete {
  id: string;
  displayName: string;
  fullName?: string;
  jersey?: string;
  position?: { name?: string; displayName?: string; abbreviation?: string; slug?: string };
  team?: { id?: string; displayName?: string; slug?: string };
  age?: number;
  displayHeight?: string;
  displayWeight?: string;
  dateOfBirth?: string;
  citizenship?: string;
  citizenshipCountry?: { abbreviation?: string };
  flag?: { href?: string; alt?: string };
  leagueSlug?: string;
  leagueName?: string;
  seasonYear?: number;
  stats: EspnAthleteStat[];
}

/** 球员详情（`common/v3`，不需要联赛段），`data/playerData` 兜底用。 */
export async function espnAthlete(athleteId: string | number): Promise<EspnAthlete | null> {
  try {
    const data = await getJson<{
      athlete?: {
        id?: string;
        displayName?: string;
        fullName?: string;
        jersey?: string;
        position?: { name?: string; displayName?: string; abbreviation?: string; slug?: string };
        team?: { id?: string; displayName?: string; slug?: string };
        age?: number;
        displayHeight?: string;
        displayWeight?: string;
        dateOfBirth?: string;
        citizenship?: string;
        citizenshipCountry?: { abbreviation?: string };
        flag?: { href?: string; alt?: string };
        statsSummary?: { statistics?: EspnAthleteStat[] };
      };
      season?: { year?: number };
      league?: { name?: string; slug?: string };
    }>(`${ESPN_COMMON}/athletes/${athleteId}`, 3600);
    const a = data.athlete;
    if (!a?.id) return null;
    return {
      id: a.id,
      displayName: a.displayName ?? a.id,
      fullName: a.fullName,
      jersey: a.jersey,
      position: a.position,
      team: a.team,
      age: a.age,
      displayHeight: a.displayHeight,
      displayWeight: a.displayWeight,
      dateOfBirth: a.dateOfBirth,
      citizenship: a.citizenship,
      citizenshipCountry: a.citizenshipCountry,
      flag: a.flag,
      leagueSlug: data.league?.slug,
      leagueName: data.league?.name,
      seasonYear: data.season?.year,
      stats: a.statsSummary?.statistics ?? [],
    };
  } catch {
    return null;
  }
}

export interface EspnSearchHit {
  type?: string;
  uid?: string;
  id?: string;
  displayName?: string;
  subtitle?: string;
  description?: string;
  defaultLeagueSlug?: string;
}

/** ESPN 搜索，用于球队/球员名字对不上时的兜底消歧。 */
export async function espnSearch(query: string, limit = 10): Promise<EspnSearchHit[]> {
  const q = encodeURIComponent(query.trim());
  if (!q) return [];
  const data = await getJson<{ results?: { type?: string; contents?: EspnSearchHit[] }[] }>(
    `${ESPN_SEARCH}?query=${q}&limit=${limit}`,
    3600,
  );
  const out: EspnSearchHit[] = [];
  for (const group of data.results ?? []) {
    for (const c of group.contents ?? []) out.push({ ...c, type: c.type ?? group.type });
  }
  return out;
}

/** 从 ESPN search uid（`s:600~a:280555` / `s:600~t:359`）取数字 id。 */
export function espnIdFromUid(uid?: string): number | null {
  const m = /~[at]:(\d+)/.exec(uid ?? "");
  return m ? Number(m[1]) : null;
}

/* --------------------------------- 新闻 --------------------------------- */

export interface EspnNewsItem {
  id: string;
  imageUrl?: string;
  title: string;
  gmtTime: string;
  sourceStr?: string;
  sourceIconUrl?: string;
  page?: { url?: string };
}

interface EspnArticle {
  id?: string | number;
  headline?: string;
  published?: string;
  images?: { url?: string }[];
  links?: { web?: { href?: string } };
}

/**
 * `worldnews` 的备用实现：ESPN 足球新闻（英文标题，交给 translate.ts 中文化）。
 * 单个联赛的 feed 固定只给 6 条，所以同时拉几个主要联赛再按时间合并去重。
 */
const NEWS_FEEDS = ["all", "eng.1", "esp.1", "uefa.champions", "ger.1", "ita.1", "fra.1"];

export async function espnNews(league = "all", limit = 24): Promise<EspnNewsItem[]> {
  const feeds = league === "all" ? NEWS_FEEDS : [league];
  const results = await Promise.all(
    feeds.map((f) =>
      getJson<{ articles?: EspnArticle[] }>(
        f === "all"
          ? `https://site.api.espn.com/apis/site/v2/sports/soccer/all/news`
          : `${ESPN_SITE}/${f}/news`,
        300,
      ).catch(() => ({ articles: [] as EspnArticle[] })),
    ),
  );

  const seen = new Set<string>();
  const items: EspnNewsItem[] = [];
  for (const r of results) {
    for (const a of r.articles ?? []) {
      const id = `espn-${a.id ?? a.headline ?? items.length}`;
      if (seen.has(id) || !a.headline) continue;
      seen.add(id);
      items.push({
        id,
        title: a.headline,
        imageUrl: a.images?.[0]?.url,
        gmtTime: a.published ?? new Date().toISOString(),
        sourceStr: "ESPN",
        page: { url: a.links?.web?.href },
      });
    }
  }

  items.sort((x, y) => Date.parse(y.gmtTime) - Date.parse(x.gmtTime));
  return items.slice(0, limit);
}

/** 比赛详情兜底（目前只取比分/状态，供比赛页在 fotmob 挂掉时显示个大概）。 */
export async function espnMatchSummary(eventId: string): Promise<{
  home: FmTeamRef;
  away: FmTeamRef;
  scoreStr?: string;
  statusText: string;
  venue?: string;
} | null> {
  try {
    const d = await getJson<{
      header?: { competitions?: { competitors?: EspnCompetitor[]; venue?: { fullName?: string } }[] };
    }>(`${ESPN_SITE}/all/summary?event=${eventId}`, 60);
    const comp = d.header?.competitions?.[0];
    const comps = comp?.competitors ?? [];
    const home = comps.find((c) => c.homeAway === "home");
    const away = comps.find((c) => c.homeAway === "away");
    if (!home?.team || !away?.team) return null;
    return {
      home: teamRef(home.team),
      away: teamRef(away.team),
      scoreStr: `${home.score ?? 0} - ${away.score ?? 0}`,
      statusText: "",
      venue: comp?.venue?.fullName,
    };
  } catch {
    return null;
  }
}

export const ESPN_DATE = DATE_CN;
export { ESPN_CORE };
