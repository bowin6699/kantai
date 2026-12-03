/**
 * ESPN 赔率适配器（比赛页赔率面板的唯一数据源）。
 *
 * 背景：FotMob 上游已不下发赔率（`matchOdds` 返回 204），只有 ESPN 还有。
 * 数据位置（已用真实响应确认，2026-11 实测）：
 *   GET https://site.api.espn.com/apis/site/v2/sports/soccer/{slug}/scoreboard?dates=YYYYMMDD
 *   events[].competitions[0].odds[0] = {
 *     provider: { name: "DraftKings" },          // 也可能是 "Bet 365" 等，不要写死
 *     overUnder: 2.5,                            // 大小球盘口
 *     moneyline: { home/draw/away: { open/close: { odds: "+450" } } },   // 主/平/客 美式赔率
 *     drawOdds: { moneyLine: 320 },              // 平局赔率（数字形式，等价 +320）
 *     total: { over/under: { open/close: { line: "o2.5", odds: "-145" } } },
 *   }
 * 注意：同一个 scoreboard 里有的场次没有 odds（空数组/缺字段），必须优雅降级。
 *
 * 设计：
 *  1. 联赛 slug：先查已知联赛 id 映射，再用 `lib/sources/espn.ts` 的 `espnLeagueByName()`
 *     精确匹配，最后按名称模糊匹配（ESPN 的联赛名常带国家前缀，如 "English Premier League"，
 *     而且 "Champions League" 在 UEFA/CAF/AFC 各有一份，需要消歧）。
 *  2. 日期：ESPN 的 `dates` 按美东日期切日，所以同时查「UTC 日期」与「纽约日期」两天。
 *  3. 场次：在 scoreboard 里按队名（去重音/去 FC 等噪声）+ 开球时间匹配本场，
 *     只信「两队都对上」或「开球时间仅差几分钟且至少一队对上」的场次，宁缺毋滥。
 *  4. 缓存：scoreboard `next: { revalidate: 300 }`（5 分钟）；联赛清单 1 天。
 *
 * 只读复用 `lib/sources/espn.ts`，不修改它；`normName()` 已导出，直接拿来用。
 */

import { espnLeagueByName, normName } from "@/lib/sources/espn";

const ESPN_SITE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const ESPN_LEAGUE_DROPDOWN =
  "https://site.web.api.espn.com/apis/site/v2/leagues/dropdown?sport=soccer&limit=500";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** 赔率每 5 分钟刷新一次足够（ESPN 自己也按天出盘）。 */
const ODDS_REVALIDATE = 300;
/** 联赛清单变化很慢。 */
const LEAGUES_REVALIDATE = 86_400;
const TIMEOUT_MS = 9000;
const LEAGUE_LIST_TTL = 6 * 3600_000;

/* ------------------------------- 基础请求 ------------------------------- */

async function getJson<T>(url: string, revalidate: number): Promise<T> {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json, text/plain, */*" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    next: { revalidate },
  });
  // ESPN 无数据时偶发 204；这里当普通空响应处理，让调用方降级。
  if (!res.ok) throw new Error(`ESPN ${res.status} ${url}`);
  return (await res.json()) as T;
}

/* --------------------------- 联赛 slug 解析 --------------------------- */

export interface EspnLeagueLite {
  id?: string;
  name?: string;
  slug?: string;
  abbreviation?: string;
  shortName?: string;
  midsizeName?: string;
}

/**
 * 已知联赛 id → ESPN slug。
 *
 * 只收录「名字匹配不可靠」的高频赛事：
 *  - 带国家前缀：FotMob 叫 "Premier League"，ESPN 叫 "English Premier League"；
 *  - 同名多份：FotMob 的 "Champions League" 对应 UEFA，而 ESPN 还有 AFC/CAF 同名赛事；
 *  - 名字完全不同的："Liga Portugal" ↔ ESPN "Portuguese Primeira Liga"。
 * 其余联赛走 espnLeagueByName() / 名称模糊匹配。
 */
const KNOWN_LEAGUE_SLUGS: Record<number, string> = {
  42: "uefa.champions", // 欧冠
  44: "conmebol.america", // 美洲杯
  50: "uefa.euro", // 欧洲杯
  61: "por.1", // 葡超
  73: "uefa.europa", // 欧联
  77: "fifa.world", // 世界杯
};

/** 大洲赛事前缀（FotMob ccode = "INT" 时用来避免匹配到某个国家的同名联赛）。 */
const CONTINENTAL_BONUS: Record<string, number> = {
  uefa: 200,
  conmebol: 180,
  fifa: 170,
  concacaf: 150,
  global: 120,
  caf: 120,
  afc: 110,
  ofc: 100,
};

let leagueListCache: { at: number; list: EspnLeagueLite[] } | null = null;

async function espnLeagueList(): Promise<EspnLeagueLite[]> {
  if (leagueListCache && Date.now() - leagueListCache.at < LEAGUE_LIST_TTL) {
    return leagueListCache.list;
  }
  const data = await getJson<{ leagues?: EspnLeagueLite[] }>(
    ESPN_LEAGUE_DROPDOWN,
    LEAGUES_REVALIDATE,
  );
  const list = (data.leagues ?? []).filter((l): l is EspnLeagueLite => !!l?.slug);
  leagueListCache = { at: Date.now(), list };
  return list;
}

const tokens = (s: string): string[] => (s ? s.split(" ").filter(Boolean) : []);

/**
 * 联赛名专用归一化。
 *
 * 不能用 `normName`：它会删掉 club / fc / sporting 这类「球队噪声词」，
 * 于是 "FIFA Club World Cup" 会被归一成 "fifa world cup"、"Club World Cup"
 * 变成 "world cup"，和真正的 "World Cup" 撞车（实测会选错成 fifa.cwc）。
 * 联赛名只清重音、标点、大小写。
 */
const leagueNorm = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

/** 单个名字字段与目标名的相似分（0–1000）。 */
function scoreField(norm: string, target: string, targetTokens: string[]): number {
  if (!norm) return 0;
  if (norm === target) return 1000;
  const candTokens = tokens(norm);
  if (!candTokens.length) return 0;
  const inter = candTokens.filter((t) => targetTokens.includes(t)).length;

  if (!inter) {
    // 单复数等词形差异（"friendlies" / "friendly"）：长词共同前缀 >= 5 视为弱匹配。
    const weak = candTokens.some((c) =>
      targetTokens.some(
        (t) => c.length >= 5 && t.length >= 5 && (c.startsWith(t.slice(0, 5)) || t.startsWith(c.slice(0, 5))),
      ),
    );
    return weak ? 300 : 0;
  }

  const unionSize = new Set([...candTokens, ...targetTokens]).size;
  const containment = inter / Math.min(candTokens.length, targetTokens.length);
  const jaccard = inter / unionSize;
  const extra = unionSize - inter;
  let score = 300 + containment * 200 + (jaccard >= 0.6 ? 60 : 0) - extra * 10;
  // 目标名被候选名完整包含（"Champions League" ⊂ "UEFA Champions League"）时强烈加分。
  if (containment >= 0.999) score += 200;
  return score;
}

/**
 * 给一个 ESPN 联赛打「与 FotMob 联赛名有多像」的分（不含国家/大洲加成）。
 *
 * 正名（name / slug）优先于简称（abbreviation / shortName / midsizeName）：
 * 简称常常是通用词（"Bundesliga"、"World Cup"），只作主名无匹配时的兜底，
 * 主名有匹配时只当极小权重的 tie-break（避免 "FIFA Club World Cup" 靠简称
 * 抢走 "FIFA World Cup" 的位置）。
 */
function scoreLeagueName(
  league: EspnLeagueLite,
  target: string,
  targetTokens: string[],
): number {
  const primaryFields = [league.name, league.slug];
  const secondaryFields = [league.abbreviation, league.shortName, league.midsizeName];

  let primary = 0;
  for (const field of primaryFields) {
    if (!field) continue;
    primary = Math.max(primary, scoreField(leagueNorm(field), target, targetTokens));
  }
  let secondary = 0;
  for (const field of secondaryFields) {
    if (!field) continue;
    secondary = Math.max(secondary, scoreField(leagueNorm(field), target, targetTokens));
  }

  if (primary > 0) return primary + secondary * 0.01;
  return secondary * 0.9;
}

const CONTINENTAL_PREFIXES = ["uefa", "conmebol", "concacaf", "caf", "afc", "ofc", "fifa", "global"];

/** ESPN slug 的国家/地区前缀（"eng.1" → "eng"，"uefa.champions" → "uefa"）。 */
const slugPrefix = (slug: string): string => slug.split(".")[0] ?? "";

/** 这个 ESPN 联赛是否和 FotMob 的 ccode 属于同一国家/大洲。 */
function matchesCountry(slug: string, ccode: string): boolean {
  const prefix = ccode.toLowerCase();
  if (!prefix) return true;
  const segment = slugPrefix(slug);
  if (prefix === "int") return CONTINENTAL_PREFIXES.includes(segment);
  return slug.startsWith(`${prefix}.`);
}

function pickBestLeague(
  list: EspnLeagueLite[],
  name: string,
  ccode: string,
): EspnLeagueLite | null {
  const target = leagueNorm(name);
  if (!target) return null;
  const targetTokens = tokens(target);
  const prefix = ccode.toLowerCase();

  let best: { league: EspnLeagueLite; score: number } | null = null;
  let bestSameCountry: { league: EspnLeagueLite; score: number } | null = null;

  for (const league of list) {
    const score = scoreLeagueName(league, target, targetTokens);
    if (score <= 0) continue;

    // 大洲赛事（ccode = INT）按前缀加权；女足同名赛事降权。
    // 国家队/俱乐部联赛的 ccode 则用作「硬过滤」：同一个联赛名在多国都有
    // （Bundesliga 德/奥、Serie A 意/巴），只凭名字会选错国家。
    let weighted = score;
    if (prefix === "int") {
      weighted += CONTINENTAL_BONUS[slugPrefix(league.slug ?? "")] ?? 0;
      if ((league.slug ?? "").includes(".w.")) weighted -= 80;
    }
    if (!best || weighted > best.score) best = { league, score: weighted };

    if (prefix && prefix !== "int" && matchesCountry(league.slug ?? "", ccode)) {
      if (!bestSameCountry || score > bestSameCountry.score) {
        bestSameCountry = { league, score };
      }
    }
  }

  // 有同国家的候选就优先它（哪怕别的国家有个更「像」的名字）；
  // 阈值 300 保证至少是弱匹配，不会因为国家对上就拉一个无关联赛。
  if (bestSameCountry && bestSameCountry.score >= 300) return bestSameCountry.league;
  // 阈值：至少要「某个名字字段完整包含目标名」级别，避免把无关联赛当成结果。
  return best && best.score >= 400 ? best.league : null;
}

/**
 * FotMob 联赛 → ESPN 联赛 slug。
 * 取不到返回 null（调用方降级为「无赔率」）。
 */
export async function resolveEspnLeagueSlug(input: {
  leagueId?: number | null;
  leagueName?: string | null;
  ccode?: string | null;
}): Promise<string | null> {
  const { leagueId, leagueName } = input;
  const ccode = (input.ccode ?? "").trim();

  if (leagueId && KNOWN_LEAGUE_SLUGS[leagueId]) return KNOWN_LEAGUE_SLUGS[leagueId];

  const name = leagueName?.trim();
  if (!name) return null;

  // 1) 复用 espn.ts 的精确匹配（同时按 name / slug 建索引，缓存 6h）。
  //    精确命中也要和 ccode 对得上：同名联赛可能分布在多个国家，不能盲信。
  try {
    const exact = await espnLeagueByName(name);
    if (exact?.slug && matchesCountry(exact.slug, ccode)) return exact.slug;
  } catch {
    /* 网络抖动：继续走本文件的模糊匹配 */
  }

  // 2) 名称模糊匹配（带国家/大洲加权）。
  try {
    const list = await espnLeagueList();
    return pickBestLeague(list, name, ccode)?.slug ?? null;
  } catch {
    return null;
  }
}

/* ------------------------------ 队名相似度 ------------------------------ */

/**
 * 队名归一：在 espn.ts 的 `normName()`（去重音/去 FC 等噪声词）之上补两件事：
 *  1. `ø / ß / ł / đ` 不是组合字符，NFD 分解不掉，先手写替换（Bodø → Bodo）；
 *  2. 常见「ESPN 用英文、FotMob 用本地语」的城市名做同义归一（Munich → München），
 *     两侧都过这层归一，因此不会引入方向性偏差。
 */
const TEAM_TOKEN_ALIASES: Record<string, string> = {
  munich: "munchen",
  cologne: "koln",
  hanover: "hannover",
  nuremberg: "nurnberg",
  lisbon: "lisboa",
  rome: "roma",
  milan: "milano",
  turin: "torino",
  naples: "napoli",
  florence: "firenze",
  genoa: "genova",
  inter: "internazionale",
};

function normalizeTeamName(name: string): string {
  const pre = name
    .replace(/ø/gi, "o")
    .replace(/ß/g, "ss")
    .replace(/ł/gi, "l")
    .replace(/đ/gi, "d");
  return normName(pre)
    .split(" ")
    .filter(Boolean)
    .map((word) => TEAM_TOKEN_ALIASES[word] ?? word)
    .join(" ");
}

/**
 * 队名相似度（0–1）：
 *  - 归一后完全相同 → 1；
 *  - 有共同词 → 在 Jaccard 与「单边包含率 × 0.85」中取大（"Deportivo Alavés" vs "Alavés" → 0.85）；
 *  - 无共同词但存在 >=4 字符的共同前缀 → 0.5（"Inter" vs "Internazionale"）。
 */
export function teamNameSimilarity(a: string, b: string): number {
  const na = normalizeTeamName(a);
  const nb = normalizeTeamName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const aTokens = na.split(" ");
  const bTokens = nb.split(" ");
  const bSet = new Set(bTokens);
  const inter = aTokens.filter((t) => bSet.has(t)).length;

  if (inter > 0) {
    const unionSize = new Set([...aTokens, ...bTokens]).size;
    const jaccard = inter / unionSize;
    const containment = inter / Math.min(aTokens.length, bTokens.length);
    return Math.max(jaccard, containment * 0.85);
  }

  for (const x of aTokens) {
    for (const y of bTokens) {
      const shared = Math.min(x.length, y.length);
      if (shared >= 4 && (x.startsWith(y) || y.startsWith(x))) return 0.5;
    }
  }
  return 0;
}

/* ------------------------------ ESPN 形状 ------------------------------ */

interface EspnCompetitor {
  homeAway?: string;
  team?: { displayName?: string; name?: string; shortDisplayName?: string };
}

interface EspnPrice {
  odds?: string | number;
  line?: string;
}

interface EspnPriceGroup {
  open?: EspnPrice;
  close?: EspnPrice;
}

interface EspnOddsEntry {
  provider?: { name?: string };
  overUnder?: number | string;
  /** 兼容个别赛事/运动下发的扁平字段。 */
  overOdds?: string | number;
  underOdds?: string | number;
  homeTeamOdds?: { moneyLine?: string | number; moneyline?: string | number };
  awayTeamOdds?: { moneyLine?: string | number; moneyline?: string | number };
  drawOdds?: { moneyLine?: string | number; moneyline?: string | number };
  total?: { over?: EspnPriceGroup; under?: EspnPriceGroup };
  moneyline?: { home?: EspnPriceGroup; draw?: EspnPriceGroup; away?: EspnPriceGroup };
}

interface EspnEvent {
  id?: string;
  date?: string;
  competitions?: { competitors?: EspnCompetitor[]; odds?: EspnOddsEntry[] }[];
}

/** 一份赔率报价：美式赔率原文 + 大小球盘口，交给 lib/odds.ts 换算。 */
export interface EspnOddsQuote {
  eventId: string;
  provider: string;
  /** 美式赔率原文，如 "+450" / "-175"；缺失为 null。 */
  home: string | null;
  draw: string | null;
  away: string | null;
  /** 大小球盘口，如 2.5。 */
  overUnder: number | null;
  over: string | null;
  under: string | null;
  startTime: string | null;
}

/* ------------------------------ 赔率解析 ------------------------------ */

function priceValue(...values: (string | number | null | undefined)[]): string | null {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    if (typeof value === "number") {
      if (Number.isFinite(value) && value !== 0) return String(value);
      continue;
    }
    const text = value.trim();
    if (text) return text;
  }
  return null;
}

function pickPrice(group?: EspnPriceGroup): string | null {
  // 优先收盘价（close），没有就退回开盘价（open）。
  return priceValue(group?.close?.odds, group?.open?.odds);
}

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** "o2.5" / "u2.5" / "2.5" → 2.5 */
function lineNumber(line: string | null | undefined): number | null {
  if (!line) return null;
  const m = /([0-9]+(?:\.[0-9]+)?)/.exec(line);
  return m ? Number(m[1]) : null;
}

/**
 * 从一条 odds 记录里抽 1X2 + 大小球。
 * 主客至少有一个才认为「有赔率」，否则返回 null（ESPN 会给只有大小球的残缺记录）。
 */
function oddsFromEntry(entry: EspnOddsEntry): Omit<EspnOddsQuote, "eventId" | "startTime"> | null {
  const home = priceValue(
    pickPrice(entry.moneyline?.home),
    entry.homeTeamOdds?.moneyLine,
    entry.homeTeamOdds?.moneyline,
  );
  const away = priceValue(
    pickPrice(entry.moneyline?.away),
    entry.awayTeamOdds?.moneyLine,
    entry.awayTeamOdds?.moneyline,
  );
  const draw = priceValue(
    pickPrice(entry.moneyline?.draw),
    entry.drawOdds?.moneyLine,
    entry.drawOdds?.moneyline,
  );
  const over = priceValue(pickPrice(entry.total?.over), entry.overOdds);
  const under = priceValue(pickPrice(entry.total?.under), entry.underOdds);
  const overUnder =
    toNumber(entry.overUnder) ??
    lineNumber(entry.total?.over?.close?.line) ??
    lineNumber(entry.total?.over?.open?.line);

  if (!home && !away) return null;
  return {
    provider: entry.provider?.name?.trim() || "ESPN",
    home,
    draw,
    away,
    overUnder,
    over,
    under,
  };
}

/** 同一场可能有多家 bookmaker，取字段最全的一条。 */
function quoteFromEvent(event: EspnEvent, swapSides: boolean): EspnOddsQuote | null {
  const entries = event.competitions?.[0]?.odds ?? [];
  let best: { quote: Omit<EspnOddsQuote, "eventId" | "startTime">; filled: number } | null = null;

  for (const entry of entries) {
    const quote = oddsFromEntry(entry);
    if (!quote) continue;
    const filled = [quote.home, quote.draw, quote.away, quote.over, quote.under].filter(
      (v) => v !== null,
    ).length;
    if (!best || filled > best.filled) best = { quote, filled };
  }
  if (!best) return null;

  const quote = swapSides ? { ...best.quote, home: best.quote.away, away: best.quote.home } : best.quote;
  return {
    eventId: event.id ?? "",
    startTime: event.date ?? null,
    ...quote,
  };
}

/* ------------------------------ 场次匹配 ------------------------------ */

interface RankedEvent {
  event: EspnEvent;
  score: number;
  swapSides: boolean;
}

function competitorName(competitor: EspnCompetitor | undefined): string {
  return competitor?.team?.displayName || competitor?.team?.name || competitor?.team?.shortDisplayName || "";
}

/**
 * 在 scoreboard 里给本场打分并排序。
 *
 * 不只用队名：ESPN 与 FotMob 的队名并不总是同一语言（Bayern Munich / Bayern München），
 * 所以开球时间也是强特征。但光靠时间会误配，因此要求：
 *  - 两队名都对上（含模糊）；或
 *  - 开球时间差 <=30 分钟，且两队名至少都到 0.34；或
 *  - 完全同名。
 */
function rankEvents(
  events: EspnEvent[],
  homeName: string,
  awayName: string,
  kickoffMs: number,
): RankedEvent[] {
  const ranked: RankedEvent[] = [];

  for (const event of events) {
    const competitors = event.competitions?.[0]?.competitors ?? [];
    const home = competitors.find((c) => c.homeAway === "home");
    const away = competitors.find((c) => c.homeAway === "away");
    if (!home || !away) continue;

    const directHome = teamNameSimilarity(competitorName(home), homeName);
    const directAway = teamNameSimilarity(competitorName(away), awayName);
    const swap = teamNameSimilarity(competitorName(home), awayName) + teamNameSimilarity(competitorName(away), homeName);
    const swapSides = swap > directHome + directAway + 0.5;
    const sHome = swapSides ? teamNameSimilarity(competitorName(away), homeName) : directHome;
    const sAway = swapSides ? teamNameSimilarity(competitorName(home), awayName) : directAway;

    const eventMs = event.date ? Date.parse(event.date) : Number.NaN;
    const diffMinutes =
      Number.isFinite(eventMs) && Number.isFinite(kickoffMs)
        ? Math.abs(eventMs - kickoffMs) / 60_000
        : Number.NaN;

    const exact = sHome === 1 && sAway === 1;
    const bothGood = sHome >= 0.6 && sAway >= 0.6;
    const closeTime = Number.isFinite(diffMinutes) && diffMinutes <= 30;
    const looseTime = Number.isFinite(diffMinutes) && diffMinutes <= 180;

    if (!exact && !bothGood && !(closeTime && sHome >= 0.34 && sAway >= 0.34)) continue;

    let score = sHome + sAway;
    if (exact) score += 3;
    if (bothGood) score += 1;
    if (closeTime) score += 2.5;
    else if (looseTime) score += 1;
    if (Number.isFinite(diffMinutes)) score -= Math.min(diffMinutes, 1440) / 1440;

    ranked.push({ event, score, swapSides });
  }

  return ranked.sort((a, b) => b.score - a.score);
}

/* ------------------------------- 日期候选 ------------------------------- */

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** ESPN 的 scoreboard `dates` 按美东日期切日：UTC 凌晨开球的比赛会被算到前一天。 */
function ymd(ms: number, timeZone?: string): string {
  if (!timeZone) {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}`;
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const value = (type: "year" | "month" | "day"): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${value("year")}${value("month")}${value("day")}`;
}

function candidateDates(utcTime: string): string[] {
  const ms = Date.parse(utcTime);
  if (!Number.isFinite(ms)) return [];
  const dates = [ymd(ms), ymd(ms, "America/New_York")].filter((d) => /^\d{8}$/.test(d));
  return [...new Set(dates)];
}

async function scoreboardEvents(slug: string, date: string): Promise<EspnEvent[]> {
  try {
    const data = await getJson<{ events?: EspnEvent[] }>(
      `${ESPN_SITE}/${slug}/scoreboard?dates=${date}`,
      ODDS_REVALIDATE,
    );
    return data.events ?? [];
  } catch {
    // 204 / 5xx / 超时：当作这一天没有数据，换下一个日期候选。
    return [];
  }
}

/* -------------------------------- 对外入口 -------------------------------- */

export interface EspnOddsQuery {
  /** FotMob 联赛 id（可选，已知赛事直接映射 slug）。 */
  leagueId?: number | null;
  /** FotMob 联赛英文名，如 "Premier League"。 */
  leagueName?: string | null;
  /** 联赛国家/地区代码，如 "ENG"，"INT"；用于同名联赛消歧。 */
  ccode?: string | null;
  /** 本地球队英文名（FotMob 写法）。 */
  homeName: string;
  awayName: string;
  /** 开球时间 ISO-8601（UTC）。 */
  utcTime: string;
}

/**
 * 查一场比赛的 ESPN 赔率。
 * 无赔率（联赛不支持 / 场次没开 / 接口失败）统一返回 null，调用方无需区分。
 */
export async function espnOddsForMatch(query: EspnOddsQuery): Promise<EspnOddsQuote | null> {
  const kickoffMs = Date.parse(query.utcTime);
  const slug = await resolveEspnLeagueSlug(query);
  if (!slug) return null;

  const dates = candidateDates(query.utcTime);
  if (!dates.length) return null;

  const eventLists = await Promise.all(dates.map((date) => scoreboardEvents(slug, date)));
  const seen = new Set<string>();
  const events: EspnEvent[] = [];
  for (const event of eventLists.flat()) {
    const id = event.id ?? "";
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    events.push(event);
  }
  if (!events.length) return null;

  const ranked = rankEvents(events, query.homeName, query.awayName, kickoffMs);
  for (const { event, swapSides } of ranked) {
    const quote = quoteFromEvent(event, swapSides);
    if (quote) return quote;
  }
  return null;
}
