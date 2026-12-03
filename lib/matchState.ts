/**
 * 比赛状态 / 分钟数的**唯一出口**。
 *
 * 首页「正在进行」的分钟数要与 `/match/[id]` 详情页完全一致，最大的坑不是数据源，
 * 而是格式：FotMob 的 `liveTime.short` 里夹着不可见字符（U+200E LRM、U+FEFF），
 * 撇号是 U+2019 而不是 ASCII `'`。各页面自己写 `liveTime.short || "LIVE"` 直出，
 * 于是同一场比赛看起来「首页 71′、详情页 72′」—— 其实只是字符串长得不一样。
 *
 * 所以展示层统一调用这里的两个函数：
 *   - `liveClockLabel(status)`  比赛时钟徽标（71' / 45+2' / HT / 点球 / FT / CANC / 19:30）
 *   - `matchPhaseLabel(status)` 阶段文案（上半场 / 中场休息 / 下半场 / 完场 …）
 *
 * 本模块只做纯函数转换，不依赖数据库 / 网络，客户端与服务端都可以 import。
 * 注意：不要修改 lib/format.ts 里既有的 `phaseOf()` 语义（其它组件仍在用），
 * 新代码请走这里；两套口径的差异只在于清洗与补时/点球等边界情况。
 */

import type { FmStatus } from "./fotmob";

/**
 * 兼容各处的 status 类型（`lib/fotmob` 的 FmStatus 用必填 boolean，
 * `lib/leagueTypes` 用可选 boolean），这里只要字段结构兼容即可。
 */
export type MatchStateStatus = Partial<FmStatus> & {
  utcTime?: string;
  started?: boolean;
  finished?: boolean;
  cancelled?: boolean;
  scoreStr?: string;
  reason?: { short?: string; long?: string };
  liveTime?: { short?: string; long?: string; maxTime?: number };
  halfs?: { firstHalfStarted?: boolean; secondHalfStarted?: boolean };
};
import { hhmm } from "./format";

/** 半场休息的两种上游写法。 */
const HT_RE = /^(ht|half[- ]?time|h\/t)$/i;
/** 点球大战：FotMob 目前用 reason.short = "Pens" / "Pen"。 */
const SHOOTOUT_RE = /^(pens?|penalties|shootout|pso)$/i;
/** 不可见格式字符：LRM/RLM/ZWSP/ZWJ/BOM/WJ 等。 */
const INVISIBLE_RE = /[\u200B-\u200F\u2060\uFEFF]/g;
/** 各种「撇号」统一成 ASCII '（避免全角/弯引号造成 diff 假阳性）。 */
const APOSTROPHE_RE = /[\u2018\u2019\u02BC\u2032`´]/g;

export type MatchStateLang = "zh" | "en";

/**
 * 清洗 FotMob 时钟文本：
 *   "71‎’‎"     → "71'"      （去 LRM + 弯撇号）
 *   "45+2’"    → "45+2'"
 *   "70:42"    → "70'"       （上游只给了长格式时转成分数）
 * 返回空串表示上游没给可用时钟。
 */
export function cleanLiveClock(raw?: string | null): string {
  if (!raw) return "";
  let s = raw.replace(INVISIBLE_RE, "").replace(APOSTROPHE_RE, "'").trim();
  if (!s) return "";
  if (HT_RE.test(s)) return "HT";
  if (/^\d{1,3}$/.test(s)) return `${s}'`; // 71 → 71'
  if (/^\d{1,3}\+\d{1,2}$/.test(s)) return `${s}'`; // 45+2 → 45+2'
  // 70:42（long 格式）→ 70'
  const mmss = /^(\d{1,3}):\d{2}$/.exec(s);
  if (mmss) return `${mmss[1]}'`;
  return s;
}

/** 是否正在进行（与 lib/format.ts 的 isLive 保持同一判定：started 且未 finish）。 */
export function isLiveStatus(status?: MatchStateStatus | null): boolean {
  return !!status?.started && !status?.finished && !status?.cancelled;
}

/** 是否点球大战（含「点球决胜」阶段）。 */
export function isShootout(status?: MatchStateStatus | null): boolean {
  if (!status) return false;
  const reason = status.reason?.short?.trim() ?? "";
  if (SHOOTOUT_RE.test(reason)) return true;
  const clock = `${status.liveTime?.short ?? ""} ${status.liveTime?.long ?? ""}`;
  return /penalt|shootout|pens?\b/i.test(clock);
}

/**
 * 比赛时钟徽标（所有页面统一用这个，不要再直出 liveTime.short）：
 *   未开赛 → "19:30"（本地时间）；进行中 → "71'" / "45+2'" / "HT" / "点球"；
 *   完场 → "FT"；取消 → "CANC"；延期/腰斩 → "延期" / "腰斩"。
 */
export function liveClockLabel(status?: MatchStateStatus | null): string {
  if (!status) return "";
  if (status.cancelled) return "CANC";
  if (isShootout(status)) return "点球";
  if (status.finished) return "FT";
  if (status.started) {
    const short = cleanLiveClock(status.liveTime?.short);
    if (short) return short;
    const long = cleanLiveClock(status.liveTime?.long);
    if (long) return long;
    return "LIVE";
  }
  const reason = status.reason?.short?.trim() ?? "";
  if (/^(pp|postp)$/i.test(reason)) return "延期";
  if (/^(ab|abd)$/i.test(reason)) return "腰斩";
  if (reason && reason.toUpperCase() !== "FT") return reason;
  return hhmm(status.utcTime);
}

/** 从清洗后的时钟取基准分钟（"45+2'" → 45；"71'" → 71）。 */
function clockMinute(clock: string): number | null {
  const m = /^(\d{1,3})/.exec(clock);
  return m ? Number(m[1]) : null;
}

/**
 * 阶段文案。默认中文；`lang = "en"` 给英文站用。
 * 上半场 / 中场休息 / 下半场 / 加时 / 点球大战 / 进行中（无法判断阶段时）/ 完场 / 取消 / 延期。
 */
export function matchPhaseLabel(status?: MatchStateStatus | null, lang: MatchStateLang = "zh"): string {
  const zh = lang !== "en";
  if (!status) return zh ? "未开赛" : "Not started";

  const reason = status.reason?.short?.trim() ?? "";
  if (status.cancelled) return zh ? "已取消" : "Cancelled";
  if (/^(pp|postp)$/i.test(reason)) return zh ? "延期" : "Postponed";
  if (/^(ab|abd)$/i.test(reason)) return zh ? "腰斩" : "Abandoned";
  if (status.finished) return zh ? "完场" : "Full time";
  if (isShootout(status)) return zh ? "点球大战" : "Penalties";

  if (status.started) {
    const clock = cleanLiveClock(status.liveTime?.short) || cleanLiveClock(status.liveTime?.long);
    if (HT_RE.test(clock)) return zh ? "中场休息" : "Half-time";
    const minute = clockMinute(clock);
    if (minute !== null && minute > 90) return zh ? "加时" : "Extra time";
    if (minute !== null && minute > 45) return zh ? "下半场" : "Second half";
    if (minute !== null) return zh ? "上半场" : "First half";
    // 上游没给分钟时退回 halfs 字段判断。
    if (status.halfs?.secondHalfStarted) return zh ? "下半场" : "Second half";
    if (status.halfs?.firstHalfStarted) return zh ? "上半场" : "First half";
    return zh ? "进行中" : "Live";
  }

  const kickoff = hhmm(status.utcTime);
  if (kickoff) return kickoff;
  return zh ? "未开赛" : "Not started";
}

/**
 * 一次性取全套状态，方便组件/页面减少多次调用：
 *   const { clock, phase, live, shootout, minute } = matchStateOf(match.status);
 */
export function matchStateOf(status?: MatchStateStatus | null, lang: MatchStateLang = "zh") {
  const clock = liveClockLabel(status);
  const minute = clockMinute(clock);
  return {
    clock,
    phase: matchPhaseLabel(status, lang),
    live: isLiveStatus(status),
    shootout: isShootout(status),
    minute,
  };
}
