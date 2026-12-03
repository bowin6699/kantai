/**
 * 转播列表（/tv-guide）的轮次 / 阶段文案。
 *
 * 上游 `data/tvguide` 的 `leagueStage` 和比赛页的 `tournamentStage` 不是同一套写法：
 * 2026-11-24 实测全部 43 个转播地区，实际取值只有 45 种形态：
 *   · 纯数字：`5`、`17`                                  → 第 N 轮
 *   · 杯赛分数：`1/2`、`1/4`、`1/8`、`1/16`              → 半决赛 / 1/4 决赛 …
 *   · 单阶段词：`final`、`Regular Season`
 *   · 复合串：`Group Stage - Round 5`、`Clausura - Round 17`、
 *             `Clausura - Quadrangular - Round 3`、`Championship Round - Round 7`、
 *             `Clausura - 8th Finals`
 *   · 空串
 *
 * 中文模式只输出中文：复合串按「阶段词 + 轮次」逐段翻译再拼接；某一段识别不了就
 * 丢掉该段，整串都识别不了时返回空串（调用方只显示赛事名），绝不把英文原样塞进
 * 中文模板（旧实现 `第 Group Stage - Round 5 轮` 就是这里错的）。
 * 英文模式只做归一化（`1/8` → `Round of 16`、`final` → `Final`、`5` → `Round 5`）。
 *
 * 这里不复用 `lib/zhNames.ts` 的 `zhRound`：它只认「整串就是一个阶段词」的情况，
 * 复合串会漏出 `Round 5` 这类英文，且未知值会回退成英文原文；转播列表需要的是
 * 「识别不了就整段不显示」的严格中文输出，所以单独收敛成一个纯函数，方便测试。
 */

/** 单个片段的中英文文案（两套语言都解析成功才返回，否则 null）。 */
interface Label {
  zh: string;
  en: string;
}

/** 复合串分隔符：`Group Stage - Round 5`、`Clausura – Quadrangular – Round 3`。 */
const DASH = /\s+[-–—]\s+/;

/** 已经是中文的上游值（理论上不会出现，保险起见原样返回）。 */
const CJK = /[\u4e00-\u9fff]/;

/** 杯赛分数形式：`1/8` 是「八分之一决赛」，不是 1 比 8 的比分。 */
const BRACKET_ZH: Record<string, string> = {
  "1/2": "半决赛",
  "1/4": "1/4 决赛",
  "1/8": "1/8 决赛",
  "1/16": "1/16 决赛",
  "1/32": "1/32 决赛",
};
const BRACKET_EN: Record<string, string> = {
  "1/2": "Semi-finals",
  "1/4": "Quarter-finals",
  "1/8": "Round of 16",
  "1/16": "Round of 32",
  "1/32": "Round of 64",
};

/** `Round of 16` 这类写法的中文（比分形式之外的英文写法）。 */
const ROUND_OF_ZH: Record<string, string> = {
  "4": "半决赛",
  "8": "1/4 决赛",
  "16": "1/8 决赛",
  "32": "1/16 决赛",
  "64": "1/32 决赛",
};

/** 归一化后的单个阶段词 → 中文。键已小写、连字符转空格、合并多余空格。 */
const STAGE_ZH: Record<string, string> = {
  "group stage": "小组赛",
  "group phase": "小组赛",
  "regular season": "常规赛",
  "regular phase": "常规赛",
  "league stage": "联赛阶段",
  "league phase": "联赛阶段",
  "championship round": "冠军组",
  "championship group": "冠军组",
  "relegation round": "保级组",
  "relegation group": "保级组",
  "qualification": "预选赛",
  "qualifiers": "预选赛",
  "qualifying": "预选赛",
  "qualification round": "预选赛",
  "qualifying round": "预选赛",
  "play off": "附加赛",
  "play offs": "附加赛",
  "playoff": "附加赛",
  "playoffs": "附加赛",
  "play off round": "附加赛",
  "playoff round": "附加赛",
  "play in": "附加赛",
  "play in round": "附加赛",
  knockout: "淘汰赛",
  "knockout stage": "淘汰赛",
  "knockout round": "淘汰赛",
  "knockout phase": "淘汰赛",
  final: "决赛",
  "final round": "决赛",
  "semi final": "半决赛",
  "semi finals": "半决赛",
  semifinal: "半决赛",
  semifinals: "半决赛",
  "quarter final": "1/4 决赛",
  "quarter finals": "1/4 决赛",
  quarterfinal: "1/4 决赛",
  quarterfinals: "1/4 决赛",
  "eighth final": "1/8 决赛",
  "eighth finals": "1/8 决赛",
  "8th final": "1/8 决赛",
  "8th finals": "1/8 决赛",
  "4th finals": "1/4 决赛",
  "round of 16": "1/8 决赛",
  "round of 32": "1/16 决赛",
  "round of 64": "1/32 决赛",
  "third place": "三四名决赛",
  "3rd place": "三四名决赛",
  bronze: "三四名决赛",
  "bronze final": "三四名决赛",
  "bronze medal": "三四名决赛",
  quadrangular: "四强赛",
  hexagonal: "六强赛",
  apertura: "开幕季",
  clausura: "闭幕季",
  opening: "开幕季",
  closing: "闭幕季",
  "first stage": "第一阶段",
  "second stage": "第二阶段",
  "main round": "正赛",
};

/** 英文模式下的规范写法；没登记的阶段词保留上游原文即可（本来就是英文）。 */
const STAGE_EN: Record<string, string> = {
  "group stage": "Group Stage",
  "group phase": "Group Stage",
  "regular season": "Regular Season",
  "league stage": "League Stage",
  "championship round": "Championship Round",
  "championship group": "Championship Group",
  "relegation round": "Relegation Round",
  "relegation group": "Relegation Group",
  qualification: "Qualification",
  qualifiers: "Qualifiers",
  "qualification round": "Qualification Round",
  "play off": "Play-off",
  "play offs": "Play-offs",
  playoff: "Play-offs",
  playoffs: "Play-offs",
  "play off round": "Play-off Round",
  "play in": "Play-in",
  knockout: "Knockout",
  "knockout stage": "Knockout Stage",
  final: "Final",
  "final round": "Final",
  "semi final": "Semi-finals",
  "semi finals": "Semi-finals",
  semifinal: "Semi-finals",
  semifinals: "Semi-finals",
  "quarter final": "Quarter-finals",
  "quarter finals": "Quarter-finals",
  quarterfinal: "Quarter-finals",
  quarterfinals: "Quarter-finals",
  "eighth final": "8th Finals",
  "eighth finals": "8th Finals",
  "8th final": "8th Finals",
  "8th finals": "8th Finals",
  "round of 16": "Round of 16",
  "round of 32": "Round of 32",
  "round of 64": "Round of 64",
  "third place": "Third Place",
  "3rd place": "Third Place",
  bronze: "Third Place",
  "bronze final": "Third Place",
  quadrangular: "Quadrangular",
  hexagonal: "Hexagonal",
  apertura: "Apertura",
  clausura: "Clausura",
  opening: "Opening",
  closing: "Closing",
};

/** 归一化片段：小写、破折号当空格、合并空格，便于用一张表覆盖各种写法。 */
function normalize(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[–—]/g, "-")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * 解析单个不含「 - 」的片段：轮次数字、杯赛分数、阶段词、`Round N`、`Group A`。
 * 解析不出来返回 null（调用方决定丢弃还是整串兜底）。
 */
function piece(raw: string): Label | null {
  const s = raw.trim();
  if (!s) return null;

  // 纯数字轮次：`5` → 第 5 轮
  if (/^\d+$/.test(s)) return { zh: `第 ${s} 轮`, en: `Round ${s}` };

  // 杯赛分数：`1/8` → 1/8 决赛 / Round of 16
  const bracket = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (bracket) {
    const key = `${bracket[1]}/${bracket[2]}`;
    return {
      zh: BRACKET_ZH[key] ?? `${key} 决赛`,
      en: BRACKET_EN[key] ?? key,
    };
  }

  const n = normalize(s);

  // `Round 5` / `Round5`
  const round = n.match(/^round\s*(\d+)$/);
  if (round) return { zh: `第 ${round[1]} 轮`, en: `Round ${round[1]}` };

  // `1st Round` / `2nd Round`
  const ordinal = n.match(/^(\d+)(?:st|nd|rd|th)\s+round$/);
  if (ordinal) return { zh: `第 ${ordinal[1]} 轮`, en: `Round ${ordinal[1]}` };

  // `Matchday 5`（部分联赛的另一种轮次写法）
  const matchday = n.match(/^matchday\s*(\d+)$/);
  if (matchday) return { zh: `第 ${matchday[1]} 轮`, en: `Matchday ${matchday[1]}` };

  // 阶段词（先于 Group X 判断，否则 `Group Stage` 会被当成「Stage 组」）
  const stage = STAGE_ZH[n];
  if (stage) return { zh: stage, en: STAGE_EN[n] ?? s };

  // `Round of N`（16/32/64 已在表里，其余兜底成「N 强」）
  const roundOf = n.match(/^round of\s*(\d+)$/);
  if (roundOf) {
    return {
      zh: ROUND_OF_ZH[roundOf[1]] ?? `${roundOf[1]} 强`,
      en: `Round of ${roundOf[1]}`,
    };
  }

  // `Group A` / `Grp. 1` → A 组 / 1 组
  const group = n.match(/^(?:group|grp)\.?\s*([a-z0-9]+)$/);
  if (group) {
    const g = group[1].toUpperCase();
    return { zh: `${g} 组`, en: `Group ${g}` };
  }

  return null;
}

/**
 * 复合串：`Group Stage - Round 5`、`Clausura - Quadrangular - Round 3`。
 * 尾段必须能解析成轮次/阶段，中间段逐段翻译后拼在尾段前面。
 */
function composite(raw: string): Label | null {
  const parts = raw
    .split(DASH)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;

  const tail = piece(parts[parts.length - 1]);
  if (!tail) return null;

  const headParts = parts.slice(0, -1);
  // 中文：识别不出的中间段直接丢弃，绝不把英文原样拼进中文（如 `Quadrangular`）。
  const zhHead = headParts
    .map((p) => piece(p)?.zh)
    .filter((p): p is string => Boolean(p))
    .join("");

  return {
    zh: `${zhHead}${tail.zh}`,
    en: `${headParts.join(" - ")} · ${tail.en}`,
  };
}

/**
 * 上游 `leagueStage` → 轮次文案。
 *
 * @param stage 上游原始值（`5` / `Group Stage - Round 5` / `final` …）
 * @param lang  语言，`"en"` 走英文，其余按中文
 * @returns 可直接拼在赛事名后面的文案；识别不出来时返回空串（调用方不要拼）
 */
export function roundLabel(stage: string | undefined | null, lang = "zh"): string {
  const raw = (stage ?? "").trim();
  if (!raw) return "";

  const zh = lang !== "en";
  const label = composite(raw) ?? piece(raw);
  if (label) return zh ? label.zh : label.en;

  // 上游已经是中文时原样保留（防御性，实测没有）
  if (zh && CJK.test(raw)) return raw;

  // 完全识别不出来：中文只显示赛事名，英文保留上游原文（本来就是英文）
  return zh ? "" : raw;
}
