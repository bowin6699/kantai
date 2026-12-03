import type { FmStatus } from "./fotmob";

/** 15:30 style local time from an ISO utc string */
export function hhmm(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export type MatchPhase =
  | { kind: "live"; label: string; short: string }
  | { kind: "ft"; label: string }
  | { kind: "ht"; label: string }
  | { kind: "upcoming"; label: string }
  | { kind: "off"; label: string };

export function phaseOf(status?: FmStatus): MatchPhase {
  if (!status) return { kind: "upcoming", label: "" };
  if (status.cancelled)
    return { kind: "off", label: status.reason?.short || "CANC" };
  if (status.finished) return { kind: "ft", label: "FT" };
  if (status.started) {
    const lt = status.liveTime;
    const label = lt?.short || lt?.long || "LIVE";
    if (label === "HT") return { kind: "ht", label: "HT" };
    return { kind: "live", label, short: label };
  }
  if (status.reason?.short) return { kind: "off", label: status.reason.short };
  return { kind: "upcoming", label: hhmm(status.utcTime) };
}

export function isLive(status?: FmStatus): boolean {
  return !!status?.started && !status?.finished;
}

export function scoreText(status?: FmStatus): string | null {
  if (!status) return null;
  if (status.scoreStr) return status.scoreStr.replace(/\s+/g, "");
  return null;
}

/** "2 - 1" from the two side scores, or null when not applicable */
export function sideScore(
  home?: number,
  away?: number,
): string | null {
  if (home === undefined || away === undefined) return null;
  if (home < 0 || away < 0) return null;
  return `${home} - ${away}`;
}

export function weekdayShort(date: Date, lang: string): string {
  const zh = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const en = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (lang === "zh" ? zh : en)[date.getDay()];
}

export function weekdayLong(date: Date, lang: string): string {
  const zh = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const en = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  return (lang === "zh" ? zh : en)[date.getDay()];
}

export function monthDay(date: Date, lang: string): string {
  if (lang === "zh") return `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** 本地时区「11月29日 03:45」。
 *  球队页「接下来的比赛」与「赛程难度」共用同一个格式化函数，
 *  避免一处按本地时区、一处按 UTC 日历日导致同一场比赛显示成两个日期。 */
export function matchDateTime(iso?: string, lang = "zh"): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = monthDay(d, lang);
  const t = hhmm(iso);
  return t ? `${day} ${t}` : day;
}

/** stat rows worth surfacing, in the order FotMob shows them */
export const STAT_ORDER = [
  "Ball possession",
  "Total shots",
  "Shots on target",
  "Big chances",
  "Expected goals (xG)",
  "Expected assists (xA)",
  "Accurate passes",
  "Passes",
  "Corners",
  "Fouls",
  "Yellow cards",
  "Red cards",
  "Offsides",
  "Saves",
  "Tackles",
  "Duels won",
  "Interceptions",
  "Clearances",
  "Goalkeeper saves",
  "Big chances missed",
];

export const STAT_LABEL: Record<string, string> = {
  "Ball possession": "possession",
  "Total shots": "shots",
  "Shots on target": "shotsOnTarget",
  "Big chances": "bigChances",
  "Expected goals (xG)": "expectedGoals",
  "Expected assists (xA)": "expectedAssists",
  "Accurate passes": "passAccuracy",
  Corners: "corners",
  Fouls: "fouls",
  "Yellow cards": "yellowCards",
  "Red cards": "redCards",
  Offsides: "offsides",
  Saves: "saves",
  Tackles: "tackles",
};

export function pct(v: number, total: number): number {
  if (!total) return 0;
  return Math.round((v / total) * 100);
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** FotMob nests fixtures differently per endpoint — normalise to a flat list. */
export function flatFixtures<T = unknown>(input: unknown): T[] {
  if (!input) return [];
  if (Array.isArray(input)) return input as T[];
  if (typeof input === "object") {
    const out: T[] = [];
    for (const v of Object.values(input as Record<string, unknown>)) {
      if (Array.isArray(v)) out.push(...(v as T[]));
      else if (v && typeof v === "object") {
        const nested = (v as { fixtures?: unknown }).fixtures;
        if (Array.isArray(nested)) out.push(...(nested as T[]));
      }
    }
    return out.sort(
      (a, b) =>
        new Date((a as { status?: { utcTime?: string } }).status?.utcTime ?? 0).getTime() -
        new Date((b as { status?: { utcTime?: string } }).status?.utcTime ?? 0).getTime(),
    );
  }
  return [];
}

/** 站点固定时区（UTC+8）的比赛日期 + 时间，供首页列表「跨日双行」展示。
 *
 *  背景：FotMob 的 `data/matches?date=D` 是 **UTC 日历日桶**，所以北京时间次日
 *  凌晨 00:00–07:59 的未开赛场次会出现在前一天的列表里。单行只渲染 `04:00`，
 *  用户会误读成「昨晚已踢完」。调用方用本函数拆成日期行 + 时间行即可。
 *
 *  实现约束（服务端渲染 / 客户端 hydration 必须逐字节一致）：
 *   - 显式 +8 小时算术后**只用 getUTC\*** 取数：不依赖服务器或浏览器默认时区，
 *     也不用 Intl 的默认时区，因此同一时间戳在任何环境下结果相同；
 *   - 不设置 suppressHydrationWarning 之类的旁路。
 *
 *  非法 / 空 / NaN 入参 → null（调用方回退到原有单行显示）。
 *  例：`"2026-12-01T20:00:00Z"` → `{ ymd: "20261202", md: "12/02", hhmm: "04:00" }`
 */
export function siteMatchDate(
  utcTime?: string | number | null,
): { ymd: string; md: string; hhmm: string } | null {
  if (utcTime === null || utcTime === undefined || utcTime === "") return null;
  const ms = typeof utcTime === "number" ? utcTime : Date.parse(utcTime);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + 8 * 3600 * 1000);
  const pad = (n: number): string => String(n).padStart(2, "0");
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    ymd: `${y}${pad(m)}${pad(day)}`,
    md: `${pad(m)}/${pad(day)}`,
    hhmm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  };
}
