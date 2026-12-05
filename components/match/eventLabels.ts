import type { Lang } from "@/lib/i18n";
import type { MatchEvent } from "@/lib/matchTypes";

/**
 * 赛况事件的中文/英文文案 + 图标语义映射。
 *
 * 上游（FotMob matchFacts.events）与本地镜像（onefootball.db）的事件类型并不统一：
 * - 上游：Goal / Card(+card="Yellow"|"Red"|"YellowRed") / Substitution / Half / AddedTime /
 *   VAR / Comment / Penalty / PenaltyMissed / Offside / Injury / OwnGoal …
 * - 本地：YellowCard / RedCard / YellowRedCard（见 app/match/[matchId] 的 dbEventsToTimeline）
 * 有些事件只有分钟、没有球员名（半场、全场、补时），有些 Comment 是上游占位行。
 * 这里集中判定「它是什么、该画什么图标、没有球员名时显示什么文案」，
 * 组件只负责布局与过滤，避免以后再出现「只剩一个灰点」的行。
 */

/* ================================ 类型 ================================ */

/** 图标视觉种类，EventGlyph 按它决定画什么 */
export type EventIconKind =
  | "ball" // 进球
  | "ownGoal" // 乌龙球（球 + 强调色）
  | "penalty" // 点球
  | "card" // 黄/红牌，颜色由 icon.color 决定
  | "card2" // 两黄变一红（黄红对半）
  | "sub" // 换人
  | "miss" // 未中 / 点球未进
  | "var" // VAR 回看
  | "offside" // 越位
  | "injury" // 伤停
  | "dot"; // 兜底中性圆点

export interface EventIcon {
  kind: EventIconKind;
  color: string;
}

/** 语义种类：组件用它判断进球高亮等，不直接参与图标绘制 */
export type EventKind =
  | "goal"
  | "ownGoal"
  | "penalty"
  | "penaltyMiss"
  | "miss"
  | "cardYellow"
  | "cardRed"
  | "cardSecondYellow"
  | "sub"
  | "var"
  | "offside"
  | "injury"
  | "comment"
  | "half"
  | "period"
  | "added"
  | "other";

export interface EventDescription {
  kind: EventKind;
  icon: EventIcon;
  /** 没有球员名时的主文案；Comment 的正文也放这里（有正文才渲染） */
  text: string;
  /** 有球员名时追加在名字后的说明（VAR 判罚、点球、乌龙、伤停…） */
  note: string;
  /** 居中分隔条（半场/全场/补时/阶段），不参与左右对称布局 */
  separator: boolean;
}

/* ================================ 图标 ================================ */

/* 颜色全部走令牌，深浅主题自动切换：
 * · 牌是填充图形：黄牌 --gold（只作填充）、红牌 --fm-red；
 * · 文字符号（◎ ✕ ⇄ ⚑ ✚）落在白卡上，按文字色令牌取：蓝字 --fm-accent-text、
 *   信号红 --fm-signal-text、琥珀 --fm-warn（均 ≥4.5）；⚽ 是彩色 emoji，color 不生效。 */
const DOT: EventIcon = { kind: "dot", color: "var(--fm-ink-4)" };
const BALL: EventIcon = { kind: "ball", color: "var(--fm-ink)" };
const OWN_GOAL: EventIcon = { kind: "ownGoal", color: "var(--fm-red-text)" };
const PENALTY: EventIcon = { kind: "penalty", color: "var(--fm-signal-text)" };
const PENALTY_MISS: EventIcon = { kind: "miss", color: "var(--fm-signal-text)" };
const MISS: EventIcon = { kind: "miss", color: "var(--fm-ink-4)" };
const CARD_YELLOW: EventIcon = { kind: "card", color: "var(--gold)" };
const CARD_RED: EventIcon = { kind: "card", color: "var(--fm-red)" };
const CARD_SECOND: EventIcon = { kind: "card2", color: "var(--gold)" };
const SUB: EventIcon = { kind: "sub", color: "var(--fm-accent-text)" };
const VAR: EventIcon = { kind: "var", color: "var(--fm-ink-3)" };
const OFFSIDE: EventIcon = { kind: "offside", color: "var(--fm-ink-3)" };
const INJURY: EventIcon = { kind: "injury", color: "var(--fm-warn)" };

/* ============================== 小工具 ============================== */

function pick(lang: Lang, zh: string, en: string): string {
  return lang === "zh" ? zh : en;
}

function rec(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 去掉首尾空白；上游占位行会把球员名写成单个空格，必须当空处理 */
function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function firstInt(text: string): number | null {
  const matched = text.match(/\d+/);
  if (!matched) return null;
  const value = Number(matched[0]);
  return Number.isFinite(value) ? Math.trunc(value) : null;
}

function intOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  const text = str(value);
  return text ? firstInt(text) : null;
}

/** 上游把布尔、对象、字符串混用（如 ownGoal 可能是 true 或 {}），统一按「有值」判断 */
function hasValue(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "object" && value !== null) return Object.keys(value).length > 0;
  return str(value).length > 0;
}

/* ============================== VAR ============================== */

interface VarInfo {
  keys: string[];
  pending: boolean;
}

function varInfoOf(e: MatchEvent): VarInfo {
  const block = rec(e.VAR);
  if (!block) return { keys: [], pending: false };
  const decision = rec(block.decision);
  const rawKeys = decision?.key;
  const keys = Array.isArray(rawKeys)
    ? rawKeys.filter((key): key is string => typeof key === "string" && key.trim().length > 0)
    : [];
  return { keys, pending: block.pendingDecision === true };
}

/** 已知的 VAR 判罚 key（上游 decision.key[0]） */
const VAR_DECISIONS: Record<string, readonly [string, string]> = {
  var_yellow_card_removed: ["黄牌取消", "Yellow card cancelled"],
  var_red_card_removed: ["红牌取消", "Red card cancelled"],
  var_red_card_upgraded: ["黄牌升级为红牌", "Yellow card upgraded to red"],
  var_goal_awarded: ["进球有效", "Goal awarded"],
  var_goal_disallowed: ["进球无效", "Goal disallowed"],
  var_penalty_awarded: ["判罚点球", "Penalty awarded"],
  var_penalty_cancelled: ["点球取消", "Penalty cancelled"],
  var_offside: ["越位判罚", "Offside"],
};

/** 把 VAR decision.key 翻成一句人话；未知 key 用关键词兜底，最后退回裸「VAR 回看」 */
function varDecisionLabel(rawKey: string, lang: Lang): string {
  const key = rawKey.trim().toLowerCase();
  if (!key) return "";
  const exact = VAR_DECISIONS[key];
  if (exact) return pick(lang, exact[0], exact[1]);

  const has = (part: string) => key.includes(part);
  const cancelled = has("remov") || has("cancel") || has("disallow") || has("overturn");
  if (has("second") && has("yellow")) return pick(lang, "两黄变一红", "Second yellow card");
  if (has("yellow") && cancelled) return pick(lang, "黄牌取消", "Yellow card cancelled");
  if (has("red") && cancelled) return pick(lang, "红牌取消", "Red card cancelled");
  if (has("yellow") && (has("upgrade") || has("award")))
    return pick(lang, "黄牌判罚", "Yellow card awarded");
  if (has("red") && (has("upgrade") || has("award") || has("confirm")))
    return pick(lang, "红牌判罚", "Red card awarded");
  if (has("goal") && cancelled) return pick(lang, "进球无效", "Goal disallowed");
  if (has("goal")) return pick(lang, "进球判罚", "Goal decision");
  if (has("penalt")) return pick(lang, "点球判罚", "Penalty decision");
  if (has("offside")) return pick(lang, "越位判罚", "Offside");
  return "";
}

function varLabel(e: MatchEvent, lang: Lang): string {
  const review = pick(lang, "VAR 回看", "VAR review");
  const { keys, pending } = varInfoOf(e);
  for (const key of keys) {
    const decision = varDecisionLabel(key, lang);
    if (decision) return `${review}${pick(lang, "：", ": ")}${decision}`;
  }
  return pending ? `${review}${pick(lang, "（判罚中）", " (pending)")}` : review;
}

/* ============================ 分隔行文案 ============================ */

/** 补时：「补时 +11 分钟」。上游只有英文 minutesAddedStr，优先用数字字段 */
function addedTimeLabel(e: MatchEvent, lang: Lang): string {
  const minutes =
    intOf(e.minutesAddedInput) ??
    firstInt(str(e.minutesAddedStr)) ??
    firstInt(str(e.minutesAddedKey));
  if (minutes === null) return pick(lang, "补时", "Added time");
  return pick(lang, `补时 +${minutes} 分钟`, `+${minutes} min added`);
}

/** 半场/全场：上游都记成 type=Half，优先看 halfStrShort(HT/FT) 与 halfStrKey */
function halfLabel(e: MatchEvent, lang: Lang): string {
  const short = str(e.halfStrShort).toLowerCase();
  const key = str(e.halfStrKey).toLowerCase();
  if (short === "ht" || key.includes("halftime") || key.includes("half_time") || key.includes("half-time"))
    return pick(lang, "半场结束", "Half-time");
  if (
    short === "ft" ||
    short === "aet" ||
    key.includes("fulltime") ||
    key.includes("full_time") ||
    key.includes("full-time")
  )
    return pick(lang, "全场结束", "Full-time");
  if (short === "et" || key.includes("extratime") || key.includes("extra_time"))
    return pick(lang, "加时结束", "Extra time");
  // 没有 halfStr* 的旧数据/本地镜像：沿用分钟启发式
  return Number(e.time ?? 0) <= 45
    ? pick(lang, "半场结束", "Half-time")
    : pick(lang, "全场结束", "Full-time");
}

function isMatchEnd(type: string): boolean {
  return (
    type === "end" ||
    type.includes("matchend") ||
    type.includes("match_end") ||
    type.includes("gameend") ||
    type.includes("fulltime") ||
    type.includes("full-time")
  );
}

/* ============================ 正文 / Comment ============================ */

/**
 * Comment 只有带正文时才有意义。上游空 Comment 的 player.name 是空格、swap=[{},{}]，
 * 任何字段都没有可读文本，这里返回空串，组件会整行丢弃。
 */
function commentBody(e: MatchEvent, lang: Lang): string {
  const direct = [str(e.goalDescription), str(e.cardDescription)];
  for (const text of direct) if (text) return text;
  if (varInfoOf(e).keys.length > 0) return varLabel(e, lang);
  return "";
}

/* ============================== 主映射 ============================== */

/**
 * 判定一条事件是什么、画什么图标、没有球员名时显示什么文案。
 * 组件会用 name || text 组成主文案；两者都为空时整行不渲染。
 */
export function describeEvent(e: MatchEvent, lang: Lang): EventDescription {
  const type = str(e.type).toLowerCase();
  const card = str(e.card).toLowerCase();
  const typeAndCard = `${type} ${card}`;

  // 上游占位行：只有带正文（goalDescription/cardDescription/VAR 判罚）才渲染
  if (type.includes("comment")) {
    const body = commentBody(e, lang);
    const icon = varInfoOf(e).keys.length > 0 ? VAR : DOT;
    return { kind: "comment", icon, text: body, note: body, separator: false };
  }

  // 补时：居中分隔条
  if (type.includes("added")) {
    return { kind: "added", icon: DOT, text: addedTimeLabel(e, lang), note: "", separator: true };
  }

  // 半场 / 全场 / 阶段 / 比赛结束：居中分隔条
  if (type.includes("half")) {
    if (type.includes("start"))
      return { kind: "half", icon: DOT, text: pick(lang, "下半场开始", "Second half"), note: "", separator: true };
    return { kind: "half", icon: DOT, text: halfLabel(e, lang), note: "", separator: true };
  }
  if (type.includes("period")) {
    return {
      kind: "period",
      icon: DOT,
      text: type.includes("end") ? pick(lang, "阶段结束", "Period end") : pick(lang, "阶段开始", "Period start"),
      note: "",
      separator: true,
    };
  }
  if (isMatchEnd(type)) {
    return { kind: "period", icon: DOT, text: pick(lang, "比赛结束", "Match ended"), note: "", separator: true };
  }

  // VAR 回看：中性灰蓝 VAR 徽标 + 判罚结论
  if (type.includes("var")) {
    const label = varLabel(e, lang);
    return { kind: "var", icon: VAR, text: label, note: label, separator: false };
  }

  // 黄/红牌：上游 type=Card + card=Yellow|Red|YellowRed；本地镜像 type=YellowCard|RedCard|YellowRedCard
  if (type.includes("card") || card) {
    if (/yellow[\s_-]*red|second[\s_-]*yellow|two[\s_-]*yellow/.test(typeAndCard))
      return {
        kind: "cardSecondYellow",
        icon: CARD_SECOND,
        text: pick(lang, "两黄变一红", "Second yellow"),
        note: pick(lang, "两黄变一红", "Second yellow"),
        separator: false,
      };
    if (typeAndCard.includes("red"))
      return {
        kind: "cardRed",
        icon: CARD_RED,
        text: pick(lang, "红牌", "Red card"),
        note: "",
        separator: false,
      };
    return {
      kind: "cardYellow",
      icon: CARD_YELLOW,
      text: pick(lang, "黄牌", "Yellow card"),
      note: "",
      separator: false,
    };
  }

  // 乌龙球
  if (type.includes("owngoal") || type.includes("own_goal") || type.includes("own-goal") || hasValue(e.ownGoal))
    return {
      kind: "ownGoal",
      icon: OWN_GOAL,
      text: pick(lang, "乌龙球", "Own goal"),
      note: pick(lang, "乌龙球", "Own goal"),
      separator: false,
    };

  // 进球：普通进球 / 点球 / 点球大战（都记成 type=Goal，靠 suffix/goalDescription 区分）
  if (type.includes("goal")) {
    const extra = `${str(e.suffix)} ${str(e.goalDescription)} ${str(e.goalDescriptionKey)}`.toLowerCase();
    const shootout =
      e.isPenaltyShootoutEvent === true || type.includes("shootout") || extra.includes("shootout");
    const penalty = type.includes("penalt") || extra.includes("penalt");
    const note = shootout
      ? pick(lang, "点球大战", "Penalty shootout")
      : penalty
        ? pick(lang, "点球", "Penalty")
        : "";
    return { kind: "goal", icon: BALL, text: note || pick(lang, "进球", "Goal"), note, separator: false };
  }

  // 点球未进 / 点球
  if (type.includes("penalt")) {
    if (type.includes("miss") || type.includes("saved") || hasValue(e.missedPenaltyOutcome))
      return {
        kind: "penaltyMiss",
        icon: PENALTY_MISS,
        text: pick(lang, "点球未进", "Penalty missed"),
        note: pick(lang, "点球未进", "Penalty missed"),
        separator: false,
      };
    return { kind: "penalty", icon: PENALTY, text: pick(lang, "点球", "Penalty"), note: pick(lang, "点球", "Penalty"), separator: false };
  }

  // 射门未中
  if (type.includes("miss") || type.includes("saved"))
    return { kind: "miss", icon: MISS, text: pick(lang, "射门未中", "Shot missed"), note: "", separator: false };

  // 越位
  if (type.includes("offside"))
    return { kind: "offside", icon: OFFSIDE, text: pick(lang, "越位", "Offside"), note: pick(lang, "越位", "Offside"), separator: false };

  // 换人
  if (type.includes("substitution") || type.includes("substitute"))
    return { kind: "sub", icon: SUB, text: pick(lang, "换人", "Substitution"), note: "", separator: false };

  // 伤停
  if (type.includes("injur") || e.injury === true)
    return { kind: "injury", icon: INJURY, text: pick(lang, "伤停", "Injury"), note: pick(lang, "伤停", "Injury"), separator: false };

  // 未知类型：有球员名时仍显示「灰点 + 名字」，没有名字则整行被组件过滤，绝不出现空白行
  return { kind: "other", icon: DOT, text: "", note: "", separator: false };
}
