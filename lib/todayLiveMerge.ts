/**
 * 跨零点 LIVE 合并：「今天」视图补上昨天桶里仍在踢的比赛。
 *
 * 背景（Round 32）：FotMob `data/matches?date=YYYYMMDD` 的 date 是 **UTC 日历日**，
 * 而站点时区是 Asia/Shanghai。北京时间 22:30–23:45 开球的欧洲比赛，其 UTC 日期
 * 仍属于「昨天」；过了北京 00:00 它们还在踢，但「今天」视图（date=北京今天）里
 * 没有它们 —— 首页 LIVE 统计为 0、点直播列表为空，直到比赛结束。
 *
 * 解法：只对「今天」视图，额外取 date-1（UTC 桶）的数据，把其中
 * `started && !finished`（LIVE / 中场 / 加时 / 点球，排除已取消）的场次并入今天
 * 的对应联赛分组；已完赛的场次一概不合并，其它日期视图完全不碰。
 *
 * 本模块是纯函数（只 import type，绝不 import server-only 模块），
 * 方便用 `node --experimental-strip-types` 直接跑单元测试。
 */

import type { FmLeagueGroup, FmMatch, FmMatchesResponse } from "./fotmob";

/** 站点时区：与 lib/matchTtl.ts 的 cnDateKey()、客户端 HomeClient 的 siteToday() 同口径。 */
export const SITE_TZ = "Asia/Shanghai";

const CN_OFFSET_MS = 8 * 3_600_000;
const DAY_MS = 86_400_000;

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * 站点时区（Asia/Shanghai）的 YYYYMMDD。
 *
 * 这是「今天」的唯一判断口径：BFF（lib/matchTtl.ts isTodayDate）、首页 SSR、
 * 客户端轮询（HomeClient.siteToday）都用北京时间。注意与下面 `previousUtcDateKey`
 * 的区别 —— 日期参数本身是上游的 UTC 日历日，而「是不是今天」看的是北京日期。
 */
export function siteYmd(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: SITE_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const y = get("year");
    const m = get("month");
    const d = get("day");
    if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m) && /^\d{2}$/.test(d)) return `${y}${m}${d}`;
  } catch {
    /* 运行环境缺 ICU 时走下面的固定 +08:00 回退 */
  }
  return new Date(now.getTime() + CN_OFFSET_MS).toISOString().slice(0, 10).replace(/-/g, "");
}

/**
 * 该 date（上游 UTC 日历日 YYYYMMDD）是否对应「北京时间今天」视图。
 *
 * 说明：`date` 是请求上游用的 UTC 日历日（BFF 原样透传 `data/matches?date=`），
 * 但「今天视图」的定义是「客户端站点时区（北京）的今天」—— 客户端用
 * HomeClient.siteToday() 算出北京今天再请求，BFF/SSR 必须用同一口径判断，
 * 否则北京 00:00–08:00 这段（UTC 日期还是昨天）会把跨零点合并漏掉。
 */
export function isTodayViewDate(date: string, now: Date = new Date()): boolean {
  return /^\d{8}$/.test(date) && date === siteYmd(now);
}

/** date（UTC 日历日 YYYYMMDD）的前一天，即要补取的「昨天桶」日期。 */
export function previousUtcDateKey(date: string): string {
  const t = Date.parse(
    `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T00:00:00Z`,
  );
  if (!Number.isFinite(t)) return "";
  const prev = new Date(t - DAY_MS);
  return `${prev.getUTCFullYear()}${pad2(prev.getUTCMonth() + 1)}${pad2(prev.getUTCDate())}`;
}

/** 合并进今天视图的轻量场次描述（响应头统计 / 排障 / 单测用）。 */
export interface MatchLite {
  id: number;
  leagueId: number;
  /** 实际落位的今天分组名（可能是新建分组，沿用昨天分组的名称）。 */
  leagueName: string;
  /** 来源（昨天桶）的分组名，便于排障时区分同名分组。 */
  sourceLeagueName: string;
  utcTime: string;
  home: { id: number; name: string };
  away: { id: number; name: string };
}

export interface TodayLiveMerge {
  data: FmMatchesResponse;
  merged: MatchLite[];
}

interface LiveCandidate {
  match: FmMatch;
  sourceGroup: FmLeagueGroup;
}

function timeValue(match: FmMatch): number | null {
  const raw = match.status?.utcTime;
  if (typeof raw !== "string") return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

/** 是否属于要合并的「仍在踢」：已开始、未完赛、未取消。 */
function isOngoing(match: FmMatch): boolean {
  const st = match.status;
  if (!st) return false;
  if (st.finished || st.cancelled) return false;
  return !!st.started;
}

function groupIdOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 按 utcTime 升序插入，保持目标分组原有顺序（上游 today 分组本就按开球时间升序）。 */
function insertByUtcTime(list: FmMatch[], match: FmMatch): void {
  const t = timeValue(match);
  if (t == null) {
    list.push(match);
    return;
  }
  let at = list.length;
  for (let i = 0; i < list.length; i += 1) {
    const ti = timeValue(list[i]);
    if (ti != null && ti > t) {
      at = i;
      break;
    }
  }
  list.splice(at, 0, match);
}

/**
 * 把昨天桶里仍在踢的场次合并进今天视图（纯函数，不修改入参）。
 *
 * 规则：
 *   1. 只取 yesterday 中 `status.started && !status.finished`（排除 cancelled）的场次；
 *   2. 按 match.id 去重，且跳过 today 里已经存在的同 id 场次；
 *   3. 落位：today 中 league.id 唯一 → 直接插入该分组；同 id 多个分组（世界杯小组赛
 *      这类 group 分片）→ 先按分组名匹配，匹配不到就**新建**一个分组，元数据（名称 /
 *      ccode / primaryId / parentLeagueId 等）沿用昨天的分组；
 *   4. 插入后分组内按 status.utcTime 升序。
 */
export function mergeTodayLive(
  today: FmMatchesResponse,
  yesterday: FmMatchesResponse,
): TodayLiveMerge {
  const leagues = Array.isArray(today?.leagues) ? today.leagues : [];
  const yesterdayLeagues = Array.isArray(yesterday?.leagues) ? yesterday.leagues : [];
  const merged: MatchLite[] = [];
  if (leagues.length === 0 || yesterdayLeagues.length === 0) return { data: today, merged };

  // 今天已有的所有 match.id：跨零点前已落入今天桶的场次绝不能重复合并。
  const todayIds = new Set<number>();
  for (const group of leagues) {
    for (const match of group.matches ?? []) {
      const id = groupIdOf(match?.id);
      if (id != null) todayIds.add(id);
    }
  }

  // 浅克隆分组与 matches 数组，只改副本，调用方拿到的入参始终不变。
  const groups: FmLeagueGroup[] = leagues.map((group) => ({
    ...group,
    matches: Array.isArray(group.matches) ? [...group.matches] : [],
  }));
  const byId = new Map<number, FmLeagueGroup[]>();
  const indexGroup = (group: FmLeagueGroup): void => {
    const list = byId.get(group.id) ?? [];
    if (!list.includes(group)) list.push(group);
    byId.set(group.id, list);
  };
  groups.forEach(indexGroup);

  const seen = new Set<number>();
  const candidates: LiveCandidate[] = [];
  for (const sourceGroup of yesterdayLeagues) {
    for (const match of sourceGroup.matches ?? []) {
      const id = groupIdOf(match?.id);
      if (id == null || seen.has(id)) continue;
      seen.add(id);
      if (todayIds.has(id)) continue; // 今天已有：不重复合并
      if (!isOngoing(match)) continue; // 已完赛 / 已取消：不合并
      candidates.push({ match, sourceGroup });
    }
  }
  if (candidates.length === 0) return { data: today, merged };

  // 先按开球时间排序，保证「新建分组 + 多条插入」的顺序稳定、升序。
  candidates.sort((a, b) => {
    const ta = timeValue(a.match);
    const tb = timeValue(b.match);
    if (ta == null || tb == null) return 0;
    return ta - tb;
  });

  for (const { match, sourceGroup } of candidates) {
    const leagueId = groupIdOf(match.leagueId) ?? groupIdOf(sourceGroup.id);
    if (leagueId == null) continue;

    const sameId = byId.get(leagueId) ?? [];
    let target: FmLeagueGroup | null = null;
    if (sameId.length === 1) {
      target = sameId[0];
    } else if (sameId.length > 1) {
      // 同一 league.id 在「今天」被拆成多个分组（小组赛 A/B/C…）：
      // 名称能对上才算同一个分组，对不上宁可新建，绝不把 H 组的比赛塞进 L 组。
      target = sameId.find((group) => group.name === sourceGroup.name) ?? null;
    }
    if (!target) {
      // 沿用昨天分组的元数据（名称/ccode/父联赛/排序权重…），只清空 matches。
      const { matches: _omit, ...meta } = sourceGroup;
      target = { ...meta, id: leagueId, matches: [] };
      groups.push(target);
      indexGroup(target);
    }

    insertByUtcTime(target.matches, match);
    merged.push({
      id: match.id,
      leagueId,
      leagueName: target.name,
      sourceLeagueName: sourceGroup.name,
      utcTime:
        typeof match.status?.utcTime === "string" ? match.status.utcTime : "",
      home: { id: match.home?.id ?? 0, name: match.home?.name ?? "" },
      away: { id: match.away?.id ?? 0, name: match.away?.name ?? "" },
    });
  }

  if (merged.length === 0) return { data: today, merged };
  return { data: { ...today, leagues: groups }, merged };
}

export interface TodayLiveMergeOutcome extends TodayLiveMerge {
  /** 是否尝试取过昨天桶（只有今天视图才会尝试）。 */
  attemptedYesterday: boolean;
  /** 昨天桶是否成功取到；false 表示合并降级为「只返回今天原始数据」。 */
  gotYesterday: boolean;
}

/**
 * 今天视图的合并包装：BFF 与首页 SSR 共用，避免两处各写一遍「取昨天 → 合并」。
 *
 * @param date          请求的日期（上游 UTC 日历日 YYYYMMDD）
 * @param today         今天的原始数据
 * @param loadYesterday 取昨天桶的 loader（BFF 传走单飞/微缓存/令牌桶的版本，
 *                      SSR 传 Next Data Cache 版本）。抛错或返回 null 都按降级处理，
 *                      绝不因此让今天视图变成错误页。
 * @param now           便于测试注入固定时间
 */
export async function mergeTodayLiveIfNeeded(
  date: string,
  today: FmMatchesResponse,
  loadYesterday: (yesterdayDate: string) => Promise<FmMatchesResponse | null>,
  now: Date = new Date(),
): Promise<TodayLiveMergeOutcome> {
  if (!isTodayViewDate(date, now)) {
    return { data: today, merged: [], attemptedYesterday: false, gotYesterday: false };
  }
  const yesterdayDate = previousUtcDateKey(date);
  if (!yesterdayDate) {
    return { data: today, merged: [], attemptedYesterday: false, gotYesterday: false };
  }

  let yesterday: FmMatchesResponse | null = null;
  try {
    yesterday = await loadYesterday(yesterdayDate);
  } catch {
    yesterday = null;
  }
  if (!yesterday) {
    return { data: today, merged: [], attemptedYesterday: true, gotYesterday: false };
  }

  const { data, merged } = mergeTodayLive(today, yesterday);
  return { data, merged, attemptedYesterday: true, gotYesterday: true };
}
