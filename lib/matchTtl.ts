/**
 * 自适应缓存时长 —— 500 人容量的第一层闸门（server-only）。
 *
 * 静态的 `revalidateFor()`（lib/fotmob.ts）对所有比赛一视同仁：已完赛三个月的
 * 比赛和正在踢的比赛都按 20 秒取数。真实流量里前者占绝大多数，于是白白把上游
 * 请求额度烧在「永远不会变」的数据上。
 *
 * 这里按比赛时钟给出更合理的取数节奏：
 *   进行中        20s   （比分/事件必须实时）
 *   开球前后 15min 20s  （Round 37：状态最容易滞后的窗口，含「已过开球仍未 started」）
 *   开赛前 30min  60s   （首发阵容、天气陆续下发）
 *   开赛前 3h     10min （只有赔率、伤停这类慢变数据）
 *   更早 / 已完赛 6h   （比分/统计早已定格；Round 30 从 30min 拉长，避免 500 人
 *                       容量下把上游额度烧在永远不会变的数据上。取消场次仍 30min
 *                       —— 改期/取消信息后期还可能被上游修正）
 *
 * `data/matches?date=` 按日期与「今天」的距离分级（Round 28 调整：过去不再是
 * 30 分钟心跳，而是 6–24 小时）：
 *   今天          20s（有 LIVE）/ 30s（无 LIVE）—— 比分/分钟必须实时
 *   昨天          6h   —— 末场已结束，只有极少数赛后修正
 *   更早          24h  —— 结果已完全定格
 *   明天          15min —— 开球时间/阵容可能微调
 *   更远的未来    30min —— 基本只有新增场次
 *
 * 快速翻历史/未来时，几乎全部命中 Next Data Cache，不会烧上游额度。
 *
 * 另有 `matchesDateCacheControl()`：给浏览器/中间缓存用的响应头策略。今天必须
 * `no-store`（否则浏览器/代理会拿旧 JSON，首页分钟数比详情页慢 20–40 分钟）。
 *
 * 注意：本模块 import lib/db.ts（node:sqlite），**只能被服务端代码引用**。
 * lib/fotmob.ts 被客户端组件 import，所以自适应 TTL 必须放在这里、由调用点显式传参。
 */

import { getDb } from "./db";
import {
  MATCH_DETAILS_UNKNOWN_REVALIDATE,
  matchDetailsRevalidateFor,
} from "./matchTtlPure";

const CN_OFFSET_MS = 8 * 3_600_000;
const DAY_MS = 86_400_000;
const LOOKUP_TTL_MS = 30_000;
const CACHE_MAX = 4_000;

/** 赛程列表的分级 TTL（秒）—— BFF 与首页共用，含响应头策略常量。 */
export const MATCHES_TODAY_LIVE_REVALIDATE = 20;
export const MATCHES_TODAY_REVALIDATE = 25;
export const MATCHES_HISTORY_MAX_AGE = 21_600; // 6h（浏览器/代理响应头）
/** UTC「昨天」桶的取数节奏（秒）：跨零点窗口内必须 ≤25s，见 matchesDateRevalidate 注释。 */
export const MATCHES_HOT_PAST_REVALIDATE = 20;
export const MATCHES_FUTURE_MAX_AGE = 900; // 15min

const lookups = new Map<string, { at: number; value: number | null; ttl: number }>();

/** 今天是否有 LIVE 比赛（DB 是否已有 live 行）；30s 微缓存，避免每个请求都扫表。 */
const liveToday = { at: 0, value: false };

function db(): ReturnType<typeof getDb> | null {
  try {
    return getDb();
  } catch {
    return null;
  }
}

function matchTimes(matchId: number): { start: number; status: string } | null {
  const conn = db();
  if (!conn) return null;
  try {
    const row = conn
      .prepare("SELECT utc_time, status FROM matches WHERE id = ?")
      .get(matchId) as { utc_time?: string; status?: string } | undefined;
    if (!row?.utc_time) return null;
    const start = Date.parse(row.utc_time);
    if (!Number.isFinite(start)) return null;
    return { start, status: String(row.status ?? "") };
  } catch {
    return null;
  }
}

/**
 * 单场比赛详情的取数节奏（秒）；id 非法返回 null（调用方回落到默认策略）。
 *
 * Round 37 修复：
 *   - 状态比较改为大小写归一化（`lib/matchIngest.ts` 写入的是大写 `"LIVE"`，
 *     旧代码判 `"live"` 导致直播 20s 分支永不命中，实际跑 30s）。
 *   - 开球前后 15 分钟（含「已过开球但仍未 started」）统一 20s，
 *     杜绝复用十几分钟前的赛前旧 JSON。
 */
export function matchDetailsRevalidate(matchId: string | number): number | null {
  const id = Number(matchId);
  if (!Number.isInteger(id) || id <= 0) return null;

  const cacheKey = `m:${id}`;
  const now = Date.now();
  const hit = lookups.get(cacheKey);
  if (hit && now - hit.at < hit.ttl) return hit.value;

  const t = matchTimes(id);
  const value = t
    ? matchDetailsRevalidateFor(t.status, t.start, now)
    : MATCH_DETAILS_UNKNOWN_REVALIDATE;

  // 20s 档不要被 30s 的查询缓存拖住：短档自己就是缓存有效期的上界。
  const ttl = Math.min(LOOKUP_TTL_MS, Math.max(5_000, value * 1_000));
  if (lookups.size > CACHE_MAX) lookups.clear();
  lookups.set(cacheKey, { at: now, value, ttl });
  return value;
}

/** 进程内 SWR 缓存用的毫秒 TTL（与取数节奏同档，5s 下限）。 */
export function matchDetailsTtlMs(matchId: string | number): number {
  const sec = matchDetailsRevalidate(matchId) ?? MATCH_DETAILS_UNKNOWN_REVALIDATE;
  return Math.max(5_000, sec * 1_000);
}

/** 北京时间「今天」的 YYYYMMDD（BFF/页面/测试脚本共用同一口径）。 */
export function cnDateKey(offsetDays = 0): string {
  const shifted = Date.now() + CN_OFFSET_MS + offsetDays * DAY_MS;
  return new Date(shifted).toISOString().slice(0, 10).replace(/-/g, "");
}

/** 是否是北京时间「今天」的 YYYYMMDD。 */
export function isTodayDate(date: string): boolean {
  return /^\d{8}$/.test(date) && date === cnDateKey(0);
}

/** 是否是北京时间「昨天」的 YYYYMMDD。 */
export function isYesterdayDate(date: string): boolean {
  return /^\d{8}$/.test(date) && date === cnDateKey(-1);
}

/**
 * 是否属于「跨零点热窗口」的日期桶（今天或昨天）。
 *
 * FotMob 的 date 是 UTC 日历日，北京凌晨仍在踢/刚结束的场次落在「昨天」桶。
 * 这两个桶必须走同一套短 TTL（≤25s）+ no-store + singleflight，否则首页与
 * 详情页会出现 2 分钟级别的新鲜度差（Round 34 线上事故）。
 */
export function isHotScheduleDate(date: string): boolean {
  return isTodayDate(date) || isYesterdayDate(date);
}

/**
 * 日期字符串与「今天」的距离（天）：今天 0、昨天 1、明天 -1。
 * 非法日期返回 null。
 */
export function dayDiffFromToday(date: string): number | null {
  if (!/^\d{8}$/.test(date)) return null;
  const target = Date.parse(
    `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T00:00:00Z`,
  );
  if (!Number.isFinite(target)) return null;
  const today = Date.parse(`${cnDateKey(0).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")}T00:00:00Z`);
  return Math.round((today - target) / DAY_MS);
}

/**
 * 是否有「正在进行」的比赛（DB 里 status='live' 且开球时间在近 12h 内）。
 * 用于决定今天取 20s 还是 30s 档；结果 30s 微缓存，避免每个请求都扫表。
 * 用「近 12h 开球」而不是「今天列表」是为了覆盖凌晨仍在踢的欧洲场次。
 */
function hasRecentLiveMatches(): boolean {
  const now = Date.now();
  if (now - liveToday.at < LOOKUP_TTL_MS) return liveToday.value;
  let value = false;
  const conn = db();
  if (conn) {
    try {
      const from = new Date(now - 12 * 3_600_000).toISOString();
      const row = conn
        .prepare("SELECT 1 FROM matches WHERE UPPER(status) = 'LIVE' AND utc_time > ? LIMIT 1")
        .get(from);
      value = !!row;
    } catch {
      value = false;
    }
  }
  liveToday.at = now;
  liveToday.value = value;
  return value;
}


/** 某一天的赛程列表取数节奏（秒）；日期格式 YYYYMMDD（北京时间）。 */
export function matchesDateRevalidate(date: string): number | null {
  const diff = dayDiffFromToday(date);
  if (diff === null) return null;

  if (diff === 0) {
    // 今天：有 LIVE 必须 20s 档；没有 LIVE 也只需 30s（开赛前阵容/时间会变）。
    return hasRecentLiveMatches() ? MATCHES_TODAY_LIVE_REVALIDATE : MATCHES_TODAY_REVALIDATE;
  }
  if (diff === 1) {
    // 昨天（UTC 日历日的昨天）桶是「跨零点热区」：
    // FotMob 的 date 是 UTC 日历日，北京 00:00–08:00 期间，刚踢完/仍在踢的欧洲场次
    // 全部落在「昨天」桶里（实测 00:30 有 15 场 LIVE）。Round 34 线上事故：
    // 该桶此前在 24h 内给 120s，列表比详情页（20s）慢 2 分钟以上，首页出现
    // 「详情已 FT、首页仍未结束」的观感。规则改为：只要还在 UTC 今天/昨天窗口内，
    // 该桶 TTL 严格 ≤25s（取 20s），与今天桶同一个新鲜度档位。
    return MATCHES_HOT_PAST_REVALIDATE;
  }
  if (diff > 1) return diff <= 7 ? MATCHES_HISTORY_MAX_AGE : 24 * 3_600; // 一周内 6h，更早 24h
  if (diff === -1) return MATCHES_FUTURE_MAX_AGE; // 明天：开球时间可能微调，15min
  return 1_800; // 更远的未来：基本不变，30min
}

/**
 * `data/matches?date=` 的浏览器/中间缓存响应头策略（C 层防滞后）。
 * 今天必须 no-store：只要浏览器或代理缓存了旧 JSON，客户端轮询就会拿到 20–40
 * 分钟前的分钟数，而详情页（matchDetails，20s）是新鲜的 —— 这正是线上 bug 的
 * 客户端可感知形态。历史/未来允许中间缓存，但把 s-maxage 压到分级 TTL 量级。
 */
export function matchesDateCacheControl(date: string): string {
  const diff = dayDiffFromToday(date);
  if (diff === null) return "no-store";
  if (diff === 0) return "no-store";
  if (diff < 0) return `public, s-maxage=${MATCHES_FUTURE_MAX_AGE}`;
  if (diff === 1) {
    // 昨天桶同样处于跨零点热窗口：浏览器/中间代理绝不能缓存（否则首页轮询
    // 拿到的还是 2 分钟前的「未结束」状态）。
    return "no-store";
  }
  return `public, s-maxage=${diff <= 7 ? MATCHES_HISTORY_MAX_AGE : 86_400}`;
}


/**
 * 按 key（BFF 的 `data/xxx?yyy=zzz` 形式）给出自适应时长；不确定就返回 null，
 * 调用方回落到 `revalidateFor(key)`。
 */
export function adaptiveRevalidate(key: string): number | null {
  try {
    const [path, query = ""] = key.split("?");
    const params = new URLSearchParams(query);
    if (path === "data/matchDetails") {
      const id = params.get("matchId");
      if (id) return matchDetailsRevalidate(id);
      return null;
    }
    if (path === "data/matches") {
      const date = params.get("date");
      if (date) return matchesDateRevalidate(date);
      return null;
    }
  } catch {
    return null;
  }
  return null;
}
