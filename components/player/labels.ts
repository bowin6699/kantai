/**
 * 球员页的中文映射与纯格式化函数（服务端 / 客户端共用，无副作用）。
 */

import type { StatItem, TrophyList } from "./types";
import { formatStat } from "@/lib/statFormat";

/* -------------------------------- 属性 / 位置 ------------------------------- */

export const TITLE_ZH: Record<string, string> = {
  Height: "身高",
  Shirt: "号码",
  Age: "年龄",
  "Preferred foot": "惯用脚",
  Country: "国籍",
  "Date of birth": "出生日期",
  "Contract end": "合同到期",
  "Market value": "身价",
  "Place of birth": "出生地",
  Citizenship: "国籍",
};

export const FOOT_ZH: Record<string, string> = {
  right: "右脚",
  left: "左脚",
  both: "双脚",
  either: "双脚",
};

/**
 * 位置中文名。
 *
 * 上游实际返回值有三种写法（实测）：`Right Back`（空格）、`Right-Back`（连字符）、
 * `defender` / `keeper`（全小写、单数），所以查表前统一归一化，不要依赖精确匹配。
 */
export const POSITION_ZH: Record<string, string> = {
  goalkeeper: "门将",
  keeper: "门将",
  gk: "门将",
  "centre back": "中后卫",
  "center back": "中后卫",
  "centre-back": "中后卫",
  "center-back": "中后卫",
  cb: "中后卫",
  "right back": "右后卫",
  "right-back": "右后卫",
  rb: "右后卫",
  "left back": "左后卫",
  "left-back": "左后卫",
  lb: "左后卫",
  "wing back": "边翼卫",
  "right wing back": "右翼卫",
  "left wing back": "左翼卫",
  "defensive midfielder": "防守中场",
  dm: "防守中场",
  "central midfielder": "中场",
  cm: "中场",
  "attacking midfielder": "进攻中场",
  am: "进攻中场",
  "right midfielder": "右中场",
  rm: "右中场",
  "left midfielder": "左中场",
  lm: "左中场",
  "right winger": "右边锋",
  rw: "右边锋",
  "left winger": "左边锋",
  lw: "左边锋",
  "centre forward": "中锋",
  "center forward": "中锋",
  "centre-forward": "中锋",
  "center-forward": "中锋",
  cf: "中锋",
  striker: "前锋",
  st: "前锋",
  "second striker": "二前锋",
  ss: "二前锋",
  forward: "前锋",
  attacker: "前锋",
  midfielder: "中场",
  defender: "后卫",
  coach: "教练",
  manager: "主教练",
};

/** `Right-Back` / `right back` / `Right Back` → `right back` */
const normPos = (label: string) =>
  label
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const posZh = (label?: string) => {
  if (!label) return "";
  return POSITION_ZH[normPos(label)] ?? label;
};

/* --------------------------------- 关键数据 -------------------------------- */

export const KEY_STAT_ZH: Record<string, string> = {
  matches_uppercase: "出场",
  started: "首发",
  goals: "进球",
  assists: "助攻",
  rating: "评分",
  minutes_played: "时间",
  yellow_cards: "黄牌",
  red_cards: "红牌",
  goals_conceded: "失球",
  saved_penalties: "扑出点球",
};

/**
 * 上游字段别名：2026-11 起 `mainLeague.stats[].localizedTitleId` 把首发的 id
 * 从 `started` 改成了 `player_started_matches`，导致「关键数据」少了首发那一格。
 * 这里把别名归一到老 id，页面与门禁都不必跟着上游改。
 */
export const KEY_STAT_ALIAS: Record<string, string> = {
  player_started_matches: "started",
  matches: "matches_uppercase",
};

export const KEY_STAT_ORDER = [
  "matches_uppercase",
  "started",
  "goals",
  "assists",
  "rating",
  "minutes_played",
  "yellow_cards",
  "red_cards",
];

export const KEY_STAT_ORDER_GK = [
  "matches_uppercase",
  "started",
  "goals_conceded",
  "saved_penalties",
  "rating",
  "minutes_played",
  "yellow_cards",
  "red_cards",
];

/* --------------------------------- 伤病 ---------------------------------- */

export const INJURY_ZH: Record<string, string> = {
  Injured: "受伤",
  "Cruciate ligament injury": "十字韧带损伤",
  Knock: "轻伤",
  "Ankle injury": "脚踝受伤",
  "Hamstring injury": "腿筋受伤",
  "Muscle injury": "肌肉受伤",
  "Knee injury": "膝伤",
  "Calf injury": "小腿受伤",
  "Thigh injury": "大腿受伤",
  "Groin injury": "腹股沟受伤",
  "Back injury": "背伤",
  "Foot injury": "足伤",
  "Hip injury": "髋部受伤",
  Illness: "疾病",
};

export const injuryZh = (name?: string) => (name ? (INJURY_ZH[name] ?? name) : "受伤");

/* ------------------------------- 深度统计 -------------------------------- */

/** 41 个 `localizedTitleId` 的中文名（另含门将组的扩展项） */
export const STAT_ZH: Record<string, string> = {
  goals: "进球",
  expected_goals: "xG",
  expected_goals_on_target: "xGOT",
  non_penalty_xg: "非点球 xG",
  shots: "射门",
  ShotsOnTarget: "射正",
  headed_shots: "头球射门",
  assists: "助攻",
  expected_assists: "xA",
  successful_passes: "准确传球",
  successful_passes_accuracy: "传球成功率",
  long_balls_accurate: "精准长传",
  long_ball_succeeeded_accuracy: "长传成功率",
  line_breaking_passes: "穿透性传球",
  chances_created: "创造机会",
  big_chance_created_team_title: "创造绝佳机会",
  crosses_succeeeded: "成功传中",
  // traits 区块专用（`playerData.traits.items[].key`）
  shot_attempts: "射门尝试",
  clean_sheet: "零封",
  keeper_sweeper_actions: "门将出击",
  crosses_succeeeded_accuracy: "传中成功率",
  dribbles_succeeded: "成功过人",
  won_contest_subtitle: "过人成功率",
  duel_won: "赢得对抗",
  duel_won_percent: "对抗成功率",
  aerials_won: "赢得争顶",
  aerials_won_percent: "争顶成功率",
  touches: "触球",
  touches_opp_box: "对方禁区触球",
  dispossessed: "被断球",
  fouls_won: "被犯规",
  defensive_actions: "防守动作",
  "matchstats.headers.tackles": "抢断",
  interceptions: "拦截",
  fouls: "犯规",
  recoveries: "夺回球权",
  poss_won_att_3rd_team_title: "前场夺回球权",
  dribbled_past: "被过人",
  clearances: "解围",
  clean_sheet_team_title: "零封",
  goals_conceded_while_on_pitch: "在场失球",
  expected_goals_against_while_on_pitch: "在场 xGA",
  yellow_cards: "黄牌",
  red_cards: "红牌",
  /* 门将组（1200984 等） */
  saves: "扑救",
  save_percentage: "扑救成功率",
  goals_conceded: "失球",
  goals_prevented: "阻止进球",
  penalty_saves: "扑出点球",
  penalty_goals_conceded: "被罚进点球",
  penalty_save_percent: "点球扑救率",
  error_led_to_goal: "失误致丢球",
  keeper_sweeper: "出击解围",
  keeper_high_claim: "高空球拦截",
  blocked_shots: "被封堵射门",
  goals_subtitle: "点球进球",
  /* 跑动组（physical_metrics，534670 / 795179 / 776151 实测出现） */
  physical_metrics_topspeed: "最高速度",
  physical_metrics_distance_covered: "总跑动",
  physical_metrics_running: "跑动",
  physical_metrics_sprinting: "冲刺",
  physical_metrics_number_of_sprints: "冲刺次数",
};

export const GROUP_ZH: Record<string, string> = {
  shooting: "射门",
  passing: "传球",
  possession: "控球",
  defending: "防守",
  discipline: "纪律",
  goalkeeping: "守门",
  distribution: "出球",
  physical_metrics: "身体",
};

export const groupLabel = (g: { localizedTitleId?: string; title?: string }) =>
  GROUP_ZH[g.localizedTitleId ?? ""] ?? g.title ?? "数据";

export const statLabel = (item: StatItem) =>
  STAT_ZH[item.localizedTitleId ?? ""] ?? item.title ?? "—";

/** traits 区块的条目名（`playerData.traits.items[].key` → 中文） */
export const traitLabel = (key: string, fallback?: string) =>
  STAT_ZH[key] ?? fallback ?? key;

/** traits 区块的比较基准描述（`traits.title` 是全英文长句，这里换成中文） */
export const TRAIT_SCOPE_ZH: Record<string, string> = {
  stats_comparison_att_mid_wingers: "与同位置进攻型中场 / 边锋对比",
  stats_comparison_keepers: "与同位置门将对比",
  stats_comparison_forwards: "与同位置前锋对比",
  stats_comparison_midfielders: "与同位置中场对比",
  stats_comparison_defenders: "与同位置后卫对比",
};

export const traitScopeLabel = (key: string) =>
  TRAIT_SCOPE_ZH[key] ?? "与同位置球员对比";

/** 未命中映射的英文名按词边界截断，避免 `Total Distance C…` 这种切在单词中间 */
const clampWords = (s: string, max = 16) => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  const head = sp > 8 ? cut.slice(0, sp) : cut;
  return `${head}…`;
};
export const statLabelShort = (item: StatItem) => clampWords(statLabel(item));

/** 数值展示：`总计` 用 statValue，`每 90 分钟` 用 per90 */
export function statValueText(item: StatItem, mode: "total" | "per90"): string {
  // 统一走 lib/statFormat：percent/fraction/meter/kph 都带单位，数字带千分位
  return formatStat(
    {
      statFormat: item.statFormat,
      statValue: item.statValue,
      per90: item.per90,
      localizedTitleId: item.localizedTitleId,
    },
    mode,
  );
}

export const clampPct = (v?: number) => Math.max(0, Math.min(100, Number.isFinite(v) ? (v as number) : 0));

/* -------------------------------- 金额 / 日期 ------------------------------- */

/** €X.XXb / €X.Xm / €Xk / €N，去掉无意义的 `.0` */
export function money(v?: number | null): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  const trim = (n: number, d: number) => String(Number(n.toFixed(d)));
  if (abs >= 1e9) return `€${trim(v / 1e9, 2)}B`;
  if (abs >= 1e6) return `€${trim(v / 1e6, 1)}M`;
  if (abs >= 1e3) return `€${trim(v / 1e3, 1)}K`;
  return `€${Math.round(v)}`;
}

/** `2026-11-01T00:00:00+00:00` → `11-01` */
export const monthDay = (iso?: string) => (iso ? iso.slice(5, 10) : "");

/** `2026-11-01T…` → `2026-11` */
export const yearMonth = (iso?: string) => (iso ? iso.slice(0, 7) : "");

/** `2026-11-01T…` → `2026` */
export const yearOf = (iso?: string) => (iso ? iso.slice(0, 4) : "");

/** 比赛日期按北京时间固定格式化，避免 SSR / 客户端时区不同导致水合不一致 */
const MD_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "numeric",
  day: "numeric",
});
export function matchDay(utcTime?: string): string {
  if (!utcTime) return "—";
  const d = new Date(utcTime);
  if (Number.isNaN(d.getTime())) return "—";
  return MD_FMT.format(d);
}

/**
 * `startDate` / `endDate` 上游有两种形态（实测）：
 * - ISO 字符串：`2026-08-20T00:00:00`
 * - 毫秒时间戳数字：`1725148800000`
 * - 空串 / null / 缺失：视为无结束日期
 */
function yearFrom(v?: string | number | null): string {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "";
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? "" : String(d.getUTCFullYear());
  }
  if (typeof v === "string") return v.slice(0, 4);
  return "";
}

export function yearRange(
  start?: string | number | null,
  end?: string | number | null,
  active?: boolean,
): string {
  const s = yearFrom(start);
  const e = yearFrom(end);
  if (active || !e) return s ? `${s}–` : "—";
  return s === e ? s : `${s}–${e}`;
}

/* --------------------------------- 奖杯 ---------------------------------- */

export function trophyRows(teams: TrophyList) {
  const map = new Map<string, { count: number; seasons: string[]; clubs: string[] }>();
  for (const team of teams) {
    for (const t of team.tournaments ?? []) {
      const key = t.leagueName ?? "赛事";
      const entry = map.get(key) ?? { count: 0, seasons: [], clubs: [] };
      const won = t.seasonsWon ?? [];
      entry.count += won.length;
      entry.seasons.push(...won);
      if (team.teamName && !entry.clubs.includes(team.teamName)) entry.clubs.push(team.teamName);
      map.set(key, entry);
    }
  }
  return [...map.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);
}

/* -------------------------------- 射门类型 -------------------------------- */

export const SHOT_TYPE_ZH: Record<string, string> = {
  LeftFoot: "左脚",
  RightFoot: "右脚",
  Header: "头球",
  OtherBodyPart: "其他部位",
};

export const SHOT_FILTERS = [
  { key: "all", label: "全部" },
  { key: "LeftFoot", label: "左脚" },
  { key: "RightFoot", label: "右脚" },
  { key: "Header", label: "头球" },
];

/* -------------------------------- 转会标签 -------------------------------- */

export function transferZh(text?: string): string {
  if (!text) return "";
  const t = text.toLowerCase();
  if (t === "on loan") return "租借";
  if (t === "back from loan") return "租借回归";
  if (t === "free transfer") return "自由转会";
  return text;
}
