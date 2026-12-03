/**
 * 翻译链路的确定性预处理 + 译后质检。
 *
 * 为什么要有这一层：
 *  - 赛果缩写 `(W1 D2 L3)` 交给模型去解释，十次里总有一两次译成「W1 D2 L3」或
 *    猜错胜负含义 → 由代码确定性转换，prompt 里也不再举数字示例。
 *  - 上游正文里混着 `[Viking]` 这类抓取残留 → 预清洗直接删掉。
 *  - 模型偶尔漏译、段落错位、引号残缺 → 译后质检给出可回灌模型的修订理由。
 *
 * 所有函数都是纯函数，客户端/服务端都能安全引用。
 */

import { zhTeam } from "./zhNames";

/** 允许保留的拉丁缩写（技战术/机构/品牌），其余拉丁残留都会被标记或清理。 */
const LATIN_ALLOWLIST = new Set([
  "xG",
  "xA",
  "xGA",
  "xGOT",
  "VAR",
  "UCL",
  "UEL",
  "UECL",
  "UEFA",
  "FIFA",
  "Opta",
  "FC",
  "CF",
  "AC",
  "SC",
  "U21",
  "U23",
  "U19",
  "U17",
  "MLS",
  "NBA",
  "BBC",
  "Sky",
  "ESPN",
  "MOTM",
  "ID",
]);

/* ------------------------------------------------------------------ *
 * 专有名词保护：中文语境里必须原样保留的拉丁专名
 *
 * 为什么需要：
 *  - 译后清洗 stripGluedLatin()（本文件）与 stripResidualLatin()（translate.ts）
 *    会删掉「紧贴汉字的拉丁串」，而自然中文不带空格。裁判机构简称这类专名
 *    一旦夹在汉字之间就会被逐 token 删掉：
 *      「曼城已正式向Pro Ref投诉」→ 先删 Pro（“向Pro”命中）再删 Ref（“Ref投”命中）
 *      →「曼城已正式向 投诉」；「机构PGMOL对此」→「机构对此」。
 *  - LATIN_ALLOWLIST 只按单 token 放行，保不住 "Pro Ref" 这种多词专名。
 *    这里在清洗前把命中短语整体换成私有区占位符，清洗完再原样还原。
 *
 * 如何新增词条：直接往 PROPER_NOUN_ALLOWLIST 数组里加字符串即可——
 *  - 单词条目（如 "PGMOL"）按词边界、大小写精确匹配，不会命中 "PGMOLX" / "pgmol"；
 *  - 多词条目（如 "Pro Ref"）词间允许一个或多个空格（兼容 "Pro   Ref"）；
 *  - 只收「中文译文里本来就该保留拉丁写法」的固定专名（裁判机构/品牌简称）。
 *    大小写不固定的普通英文词、技术缩写继续走 LATIN_ALLOWLIST，不要加到这里，
 *    否则会把本该清掉的噪声一起放行。
 * ------------------------------------------------------------------ */

export const PROPER_NOUN_ALLOWLIST: readonly string[] = [
  // 英超裁判机构 Professional Game Match Officials Limited，中文稿里常原样出现。
  "PGMOL",
  // PGMOL 在中文语境里的另一种常见写法。
  "Pro Ref",
];

/** 占位符定界符（Unicode 私有区）：\uE000 + 白名单下标 + \uE001。 */
const PROTECT_START = "\uE000";
const PROTECT_END = "\uE001";
const PROTECT_MARK_RE = /\uE000(\d+)\uE001/g;

/** 专名两侧的拉丁词边界：不能紧贴拉丁字母/变音字母/数字。 */
const LATIN_EDGE = "A-Za-zÀ-ÿ0-9";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 白名单条目 → 匹配器。大小写精确（避免保护普通小写词）、词边界、词间 `\s+`；
 * 长条目优先，防止将来加入 "Pro" 这类短条目把 "Pro Ref" 抢走。
 */
const PROPER_NOUN_MATCHERS: { index: number; pattern: string }[] = PROPER_NOUN_ALLOWLIST.map(
  (term, index) => ({
    index,
    pattern: `(?<![${LATIN_EDGE}])${term
      .trim()
      .split(/\s+/)
      .map((word) => escapeRegExp(word))
      .join("\\s+")}(?![${LATIN_EDGE}])`,
  }),
).sort((a, b) => b.pattern.length - a.pattern.length);

/**
 * 把白名单里的专名整体换成私有区占位符，让清洗规则“看不见”它们。
 *
 * 纯函数、幂等安全：
 *  - 原文没有命中时原样返回（不会产生占位符）；
 *  - 对同一段文本重复调用是幂等的：第二次检测到占位符直接返回；
 *  - 正文本来含 \uE000/\uE001 时无法区分占位符与原文，原样返回并跳过保护
 *    （不清洗比误还原安全；这类字符正常译文里不会出现）。
 */
export function protectProperNouns(text: string): string {
  const source = text ?? "";
  if (!source) return source;
  if (source.includes(PROTECT_START) || source.includes(PROTECT_END)) return source;

  let out = source;
  for (const { index, pattern } of PROPER_NOUN_MATCHERS) {
    out = out.replace(new RegExp(pattern, "g"), `${PROTECT_START}${index}${PROTECT_END}`);
  }
  return out;
}

/** 还原 protectProperNouns 插入的占位符；没有占位符时原样返回（幂等）。 */
export function restoreProperNouns(text: string): string {
  const source = text ?? "";
  if (!source || !source.includes(PROTECT_START)) return source;
  return source.replace(PROTECT_MARK_RE, (whole: string, digits: string) => {
    const term = PROPER_NOUN_ALLOWLIST[Number(digits)];
    // 非法下标（如原文本来就含类似字符）原样保留，绝不误改。
    return term ?? whole;
  });
}

const LATIN_WORD_RE = /(?<![A-Za-zÀ-ÿ])[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]{0,24}(?![A-Za-zÀ-ÿ])/g;
const CJK_RE = /[\u3400-\u9fff]/;

/** 明显叠字错别字：只收这批安全词，宁可漏杀不可误杀（常常/渐渐/刚刚 都是正常词）。 */
const DUPLICATED_FIXES: [RegExp, string][] = [
  [/这这/g, "这"],
  [/那那/g, "那"],
  [/的的/g, "的"],
  [/了了/g, "了"],
  [/是是/g, "是"],
  [/在在/g, "在"],
  [/我我/g, "我"],
  [/他他/g, "他"],
  [/她她/g, "她"],
  [/它它/g, "它"],
  [/也也/g, "也"],
  [/都都/g, "都"],
  [/就就/g, "就"],
  [/很很/g, "很"],
  [/和和/g, "和"],
  [/及及/g, "及"],
  [/对对/g, "对"],
  [/为为/g, "为"],
  [/有有/g, "有"],
  [/会会/g, "会"],
  [/能能/g, "能"],
  [/又又/g, "又"],
  [/不不/g, "不"],
];

/**
 * 已知错译的确定性替换：只修「无论上下文都错」的固定写法，宁少勿滥。
 *  - `on the hour mark` 被逐词硬译成「下半场一小时后」之类 → 第60分钟。
 *  - 线上同篇混用「拉米内/拉米恩·亚马尔」→ 统一「拉明·亚马尔」（术语库口径）。
 *  - Andoni Iraola 被译成「安托尼·伊拉奥拉」→ 统一「安东尼·伊拉奥拉」。
 * 这些替换在 postCleanZh（文章正文）和 cleanZh（标题/摘要缓存）两条链路都会跑。
 */
const DETERMINISTIC_ZH_FIXES: [RegExp, string][] = [
  // 时间短语：on the hour mark 是「第60分钟」，不是「下半场一小时后」。
  [/下半场(?:一小时|一个小时|1\s*小时)(?:后|之后|左右|前后|时)?/g, "第60分钟"],
  // Lamine Yamal 统一「拉明·亚马尔」（拉米内/拉米恩/拉米妮/拉明内都是变体）。
  [/(拉米内|拉米恩|拉米妮|拉明内)\s*[·.]?\s*(亚马尔)/g, "拉明·亚马尔"],
  [/拉米内|拉米恩|拉米妮|拉明内/g, "拉明"],
  [/拉明\s*[·.]\s*亚马尔/g, "拉明·亚马尔"],
  // Andoni Iraola 统一「安东尼·伊拉奥拉」。
  [/(?:安托尼|安多尼|安东尼奥)\s*[·.]?\s*伊拉奥拉/g, "安东尼·伊拉奥拉"],
  [/伊拉欧拉/g, "伊拉奥拉"],
  // Opta 是数据源品牌：中文音译「奥普塔」直接还原成拉丁写法（「奥塔」留待重译判定）。
  [/奥普塔/g, "Opta"],
  // Sporting CP 的两种常见错写：词序颠倒的「体育葡萄牙」、另一译名「里斯本竞技」。
  [/体育葡萄牙队?/g, "葡萄牙体育"],
  [/里斯本竞技/g, "葡萄牙体育"],
];

/** 应用上面这批确定性修正；纯函数、可重复调用（幂等）。 */
export function fixKnownZhMistakes(text: string): string {
  let out = text ?? "";
  for (const [pattern, replacement] of DETERMINISTIC_ZH_FIXES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/** 括号里的赛果缩写：W1 D2 L3 / D2 L3 / L2 … */
function resultAbbrevToZh(inner: string): string | null {
  const raw = inner.trim();
  if (!raw || !/^[WDL0-9\s,，、]+$/i.test(raw)) return null;

  let win = 0;
  let draw = 0;
  let loss = 0;
  const tokens = raw.toUpperCase().match(/[WDL]\s*\d+/g);
  if (!tokens) return null;
  for (const token of tokens) {
    const letter = token[0];
    const value = Number(token.slice(1).trim());
    if (!Number.isFinite(value) || value < 0) return null;
    if (letter === "W") win += value;
    else if (letter === "D") draw += value;
    else loss += value;
  }
  if (win + draw + loss === 0) return null;

  const parts: string[] = [];
  if (win > 0) parts.push(`${win}胜`);
  if (draw > 0) parts.push(`${draw}平`);
  if (loss > 0) parts.push(`${loss}负`);
  return `（${parts.join("")}）`;
}

/**
 * 英文原文预处理：赛果缩写中文化、删除抓取残留方括号、整理空白。
 * 幂等：已经是中文的 `（2平3负）` 不会被再次改动。
 */
export function preCleanEn(text: string): string {
  let out = (text ?? "").replace(/\r\n?/g, "\n");

  // 半角/全角括号都试一遍；命中赛果缩写才替换。
  out = out.replace(/[(（]([WDL0-9\s,，、]+)[)）]/gi, (match, inner: string) => {
    const zh = resultAbbrevToZh(inner);
    return zh ?? match;
  });

  // 抓取残留：`[Viking]` 这类单个英文词的方括号标签（保留 [xG] 之类白名单）。
  out = out.replace(/\[([A-Za-z][A-Za-z0-9+ .-]{0,20})\]/g, (match, inner: string) => {
    const token = inner.trim().split(/\s+/)[0];
    return LATIN_ALLOWLIST.has(token) ? match : "";
  });

  // 空白整理。
  out = out
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return out;
}

/** 把英文直引号转换成中文弯引号，并修正 `”…“` 这种反方向配对。 */
function normalizeQuotes(text: string): string {
  let out = text;

  // 双引号：按出现顺序交替 “ 与 ”。
  let open = true;
  out = out.replace(/"/g, () => {
    const mark = open ? "“" : "”";
    open = !open;
    return mark;
  });

  // 单引号只在成对且内部有内容时才转换，避免把所有格 don't 弄坏。
  out = out.replace(/'([^'\n]{1,120})'/g, "‘$1’");

  // 反方向配对：”…“ → “…”。
  out = out.replace(/”([^“”\n]{1,200})“/g, "“$1”");

  // 奇数个右引号出现在句首/独立：去掉多余的一个。
  const opens = (out.match(/“/g) ?? []).length;
  const closes = (out.match(/”/g) ?? []).length;
  if (closes > opens) {
    let budget = closes - opens;
    out = out.replace(/”/g, (mark) => {
      if (budget > 0) {
        budget -= 1;
        return "";
      }
      return mark;
    });
  }

  return out;
}

/** 中文之间多余的空格（模型偶尔逐词输出时留下）。 */
function squeezeCjkSpaces(text: string): string {
  let out = text;
  for (let i = 0; i < 4; i += 1) {
    out = out.replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, "$1$2");
  }
  return out;
}

/** 中文句子里夹着的拉丁残渣（如「德布劳yne」）——只清理紧贴汉字的短串。 */
function stripGluedLatin(text: string): string {
  let out = text;
  // 汉字 + 拉丁串
  out = out.replace(/([\u3400-\u9fff])([A-Za-z][A-Za-z'’-]{0,20})/g, (match, cjk: string, latin: string) => {
    if (LATIN_ALLOWLIST.has(latin)) return match;
    return cjk;
  });
  // 拉丁串 + 汉字
  out = out.replace(/([A-Za-z][A-Za-z'’-]{0,20})([\u3400-\u9fff])/g, (match, latin: string, cjk: string) => {
    if (LATIN_ALLOWLIST.has(latin)) return match;
    return cjk;
  });
  return out;
}

/**
 * 中文译文后处理：叠字纠错、引号配对、去多余空格、清理夹在中文里的拉丁残渣。
 * 不改变数字、百分比、日期与白名单缩写。
 */
export function postCleanZh(text: string): string {
  let out = (text ?? "").replace(/\r\n?/g, "\n");

  for (const [pattern, replacement] of DUPLICATED_FIXES) {
    out = out.replace(pattern, replacement);
  }

  out = normalizeQuotes(out);
  out = squeezeCjkSpaces(out);
  out = fixKnownZhMistakes(out);

  // 专名（PGMOL / Pro Ref 等）先整体换成占位符，避免被下面的「紧贴汉字的
  // 拉丁残渣」与方括号标签规则逐 token 删掉；清理完再还原。
  // 只有 protect 真正生效（原文不含 PUA 定界符）时才 restore，否则原文里恰好
  // 出现的 `\uE0000\uE001` 这类字符会被误还原成白名单词条。
  const guarded = protectProperNouns(out);
  const didProtect = guarded !== out;
  if (didProtect) out = guarded;
  out = stripGluedLatin(out);

  // 方括号包裹的英文小标签（如 [Viking]）在译后仍然出现时删掉。
  out = out.replace(/[\[［]([A-Za-z][A-Za-z0-9+ .-]{0,20})[\]］]/g, (match, inner: string) => {
    const token = inner.trim().split(/\s+/)[0];
    return LATIN_ALLOWLIST.has(token) ? match : "";
  });

  if (didProtect) out = restoreProperNouns(out);

  out = out.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return out;
}

/** 一段中文里是否还有成句英文（连续 ≥3 个英文词）。 */
function hasEnglishSentence(text: string): boolean {
  const matches = text.match(/(?:\b[A-Za-zÀ-ÿ]{2,}\b[\s,.'-]*){3,}/g);
  return (matches ?? []).some((chunk) => chunk.trim().split(/\s+/).length >= 3);
}

/** 译文里是否残留 W/D/L 赛果缩写。 */
function hasResultAbbrev(text: string): boolean {
  return /(?<![A-Za-z])(?:[WDL]\s?\d)(?![A-Za-z])/.test(text) || /\([WDL]\s?\d/.test(text);
}

export interface InspectPayload {
  title?: string;
  paragraphs: string[];
}

export interface InspectResult {
  ok: boolean;
  reasons: string[];
}

/* ------------------------------------------------------------------ *
 * 同篇一致性 / 固定短语规则
 *
 * 质检（inspectTranslation）与只读校验脚本（scripts/check-translation-quality.mjs）
 * 共用这一份规则表：
 *  - checkTranslationConsistency(英文原文, 中文译文) 结合原文触发；
 *  - scanZhQuality(中文) 没有原文时只查「出现即错」的写法。
 * 规则只收线上真实出现过的错译/混译，宁可漏报不误报。
 * ------------------------------------------------------------------ */

export interface ZhQualityIssue {
  /** 稳定代码，便于脚本统计与去重。 */
  code: string;
  /** 可直接回灌给模型的中文修订理由。 */
  message: string;
}

interface PhraseSpec {
  pattern: RegExp;
  label: string;
}

interface ConsistencyRule {
  code: string;
  /** 英文原文命中才启用；缺省表示纯中文规则（任何译文都查）。 */
  trigger?: RegExp;
  /** 译文里必须出现的合规写法；缺失即判失败（仅在有英文原文时检查）。 */
  require?: RegExp;
  /** 出现即判错的写法。 */
  forbid?: PhraseSpec[];
  /** 同篇互斥写法：命中 ≥2 种即「同一实体多种译名」。 */
  variants?: PhraseSpec[];
  /** 中文语境条件：仅当译文命中才检查，避免误伤无关话题（如意大利队的蓝衣军团）。 */
  zhContext?: RegExp;
  /** 没有英文原文时（纯中文扫描）是否也检查 forbid 项。 */
  scanWithoutEn?: boolean;
  /** 给模型的修订建议。 */
  fix: string;
}

const CONSISTENCY_RULES: ConsistencyRule[] = [
  /* ── 品牌 / 数据源 ── */
  {
    code: "opta-brand",
    forbid: [
      { pattern: /欧宝体育|欧宝\s*SPORTS/i, label: "欧宝体育" },
      { pattern: /奥塔(?!维|门)/, label: "奥塔" },
      { pattern: /奥普塔|欧普塔/, label: "奥普塔" },
    ],
    fix: "Opta 是数据源品牌名，必须原样保留拉丁写法「Opta」，不能翻译成「欧宝体育」「奥塔」等中文品牌词",
    scanWithoutEn: true,
  },
  {
    code: "opta-kept",
    trigger: /(?<![A-Za-z])Opta(?![A-Za-z])/,
    require: /(?<![A-Za-z])Opta(?![A-Za-z])/,
    fix: "原文出现 Opta 时，译文必须保留「Opta」",
  },

  /* ── 绰号 ── */
  {
    code: "blaugrana",
    trigger: /(?<![A-Za-z])Blaugrana(?![A-Za-z])/i,
    require: /红蓝军团/,
    forbid: [
      { pattern: /蓝衣军(?:团)?/, label: "蓝衣军（那是意大利队）" },
      { pattern: /蓝色军团/, label: "蓝色军团" },
    ],
    fix: "Blaugrana 是巴塞罗那的绰号，只能译「红蓝军团」；「蓝衣军团」是意大利队，绝不能混用",
  },
  {
    code: "blaugrana-context",
    zhContext: /巴塞罗那|巴萨|红蓝军团/,
    forbid: [{ pattern: /蓝衣军(?:团)?/, label: "蓝衣军（那是意大利队）" }],
    fix: "写巴塞罗那/巴萨时不能用「蓝衣军团」（那是意大利队），应为「红蓝军团」",
    scanWithoutEn: true,
  },

  /* ── 球队 ── */
  {
    code: "sporting",
    // 复数守卫与 footballGlossary 的 FORM_GUARDS 保持一致（sporting director 之类不算术语）。
    trigger:
      /(?<![A-Za-z])Sporting(?![A-Za-z])(?!\s+(?:directors?|chances?|goods|life|integrity|events?|activities|calendar|success|achievements?|excellence|spirit|public|assets|quarter|kansas|braga|gijón|gijon|cristal|charleroi|covilhã|covilha|hasselt|jax))/,
    require: /葡萄牙体育/,
    forbid: [{ pattern: /里斯本竞技/, label: "里斯本竞技" }],
    fix: "Sporting CP / Sporting（葡萄牙里斯本）必须译「葡萄牙体育」，不要写「里斯本竞技」，也不要保留英文",
    scanWithoutEn: true,
  },
  {
    code: "villarreal",
    trigger: /(?<![A-Za-z])Villarreal(?![A-Za-z])/i,
    require: /比利亚雷亚尔/,
    forbid: [{ pattern: /维拉利尔|比利亚雷尔|维拉雷亚尔/, label: "维拉利尔" }],
    fix: "Villarreal 必须译「比利亚雷亚尔」（可用简称「黄潜」）",
    scanWithoutEn: true,
  },
  {
    code: "boro",
    trigger: /(?<![A-Za-z])(?:Boro|Middlesbrough)(?![A-Za-z])/i,
    require: /博罗|米德尔斯堡|米堡/,
    forbid: [{ pattern: /博尔顿/, label: "博尔顿（那是 Bolton，不是 Boro）" }],
    fix: "Boro / Middlesbrough 必须译「博罗 / 米德尔斯堡」，不能译成「博尔顿」",
  },
  {
    code: "como",
    trigger: /(?<![A-Za-z])Como(?![A-Za-z])/,
    require: /科莫/,
    fix: "Como 是意甲球队，必须译「科莫」，不能译成其他球队",
  },
  {
    code: "sabah",
    variants: [
      { pattern: /沙巴/, label: "沙巴" },
      { pattern: /萨巴/, label: "萨巴" },
      { pattern: /萨巴赫/, label: "萨巴赫" },
    ],
    fix: "同一支 Sabah 球队的译名必须统一（马来西亚沙巴队用「沙巴」），不能同篇混用「沙巴/萨巴/萨巴赫」",
    scanWithoutEn: true,
  },

  /* ── 人名 ── */
  {
    code: "iraola",
    trigger: /(?<![A-Za-z])Iraola(?![A-Za-z])/,
    require: /伊拉奥拉/,
    forbid: [
      { pattern: /(?:安托尼|安多尼|安东尼奥)\s*[·.]?\s*伊拉奥拉/, label: "安托尼·伊拉奥拉" },
      { pattern: /伊拉欧拉/, label: "伊拉欧拉" },
    ],
    fix: "Andoni Iraola 统一译「安东尼·伊拉奥拉」，简称「伊拉奥拉」",
    scanWithoutEn: true,
  },
  {
    code: "yamal",
    trigger: /(?<![A-Za-z])Yamal(?![A-Za-z])/,
    require: /亚马尔/,
    forbid: [{ pattern: /拉米内|拉米恩|拉米妮|拉明内/, label: "拉米内/拉米恩（应为「拉明」）" }],
    fix: "Lamine Yamal 统一译「拉明·亚马尔」",
    scanWithoutEn: true,
  },
  {
    code: "bellingham",
    trigger: /(?<![A-Za-z])Bellingham(?![A-Za-z])/i,
    require: /贝林厄姆/,
    forbid: [{ pattern: /贝林根|贝林亨|贝林汉姆|贝灵厄姆/, label: "贝林根/贝林亨（应为「贝林厄姆」）" }],
    fix: "Bellingham 统一译「贝林厄姆」",
    scanWithoutEn: true,
  },
  {
    code: "antony-variant",
    variants: [
      { pattern: /安东尼(?!奥)/, label: "安东尼" },
      { pattern: /安托尼/, label: "安托尼" },
    ],
    fix: "同一球员的中文译名必须统一：Antony 用「安东尼」，Andoni Iraola 用「安东尼·伊拉奥拉」，不能同篇混用「安东尼/安托尼」",
    scanWithoutEn: true,
  },

  /* ── 足球时间短语 ── */
  {
    code: "hour-mark",
    trigger: /(?<![A-Za-z])on the hour mark(?![A-Za-z])/i,
    require: /(?:第)?\s*60\s*分钟|下半场(?:第)?15分/,
    forbid: [
      { pattern: /下半场一小时(?:后|之后|左右|前后|时)?/, label: "下半场一小时后" },
      { pattern: /整点/, label: "整点" },
    ],
    fix: "on the hour mark 指比赛第 60 分钟（下半场开球后整一小时），必须译「第60分钟」，不能译成「下半场一小时后」「整点」",
  },
  {
    code: "stroke-half-time",
    trigger: /(?:on the stroke of|stroke of)\s+(?:half[- ]time|the interval)/i,
    require: /半场/,
    fix: "on the stroke of half-time 译「半场结束前」，不要逐词硬译",
  },
  {
    code: "dying-minutes",
    trigger: /dying (?:minutes|embers|seconds)/i,
    require: /最后|终场|尾声|末段|补时/,
    forbid: [{ pattern: /垂死|临终|死亡边缘/, label: "垂死/临终（直译错误）" }],
    fix: "in the dying minutes 译「最后阶段」「终场前」，不要直译成「垂死/临终」",
  },
];

/** 英文队名/人名直接留在译文里（中文稿里出现这些拉丁原词基本就是漏译）。 */
const UNTRANSLATED_ENTITY_LEAKS: [RegExp, string, string][] = [
  [/(?<![A-Za-z])Sporting CP(?![A-Za-z])/, "Sporting CP", "葡萄牙体育"],
  [/(?<![A-Za-z])Blaugrana(?![A-Za-z])/, "Blaugrana", "红蓝军团"],
  [/(?<![A-Za-z])Lamine Yamal(?![A-Za-z])/, "Lamine Yamal", "拉明·亚马尔"],
  [/(?<![A-Za-z])Villarreal(?![A-Za-z])/, "Villarreal", "比利亚雷亚尔"],
  [/(?<![A-Za-z])Iraola(?![A-Za-z])/, "Iraola", "伊拉奥拉"],
];

function ruleIssues(
  rule: ConsistencyRule,
  zhText: string,
  checkRequire: boolean,
): ZhQualityIssue[] {
  const issues: ZhQualityIssue[] = [];

  if (checkRequire && rule.require && !rule.require.test(zhText)) {
    issues.push({
      code: `${rule.code}-missing`,
      message: `译文中没有出现规定的写法：${rule.fix}。`,
    });
  }

  for (const spec of rule.forbid ?? []) {
    if (spec.pattern.test(zhText)) {
      issues.push({
        code: `${rule.code}-forbid`,
        message: `译文中出现错误写法「${spec.label}」：${rule.fix}。`,
      });
    }
  }

  if (rule.variants && rule.variants.length > 1) {
    const hits = rule.variants.filter((spec) => spec.pattern.test(zhText));
    if (hits.length > 1) {
      issues.push({
        code: `${rule.code}-mixed`,
        message: `同一实体出现多种译名写法（${hits
          .map((hit) => `「${hit.label}」`)
          .join("、")}）：${rule.fix}。`,
      });
    }
  }

  return issues;
}

function dedupeIssues(issues: ZhQualityIssue[]): ZhQualityIssue[] {
  const seen = new Set<string>();
  const unique: ZhQualityIssue[] = [];
  for (const issue of issues) {
    if (seen.has(issue.code)) continue;
    seen.add(issue.code);
    unique.push(issue);
  }
  return unique;
}

/** 纯中文质检：不依赖英文原文，查品牌错译、固定错译与同篇译名混用。 */
export function scanZhQuality(text: string): ZhQualityIssue[] {
  const zh = (text ?? "").trim();
  if (!zh) return [];

  const issues: ZhQualityIssue[] = [];
  for (const rule of CONSISTENCY_RULES) {
    if (!rule.trigger) {
      if (rule.zhContext && !rule.zhContext.test(zh)) continue;
      if (!rule.scanWithoutEn && !rule.zhContext) continue;
      issues.push(...ruleIssues(rule, zh, false));
    } else if (rule.scanWithoutEn) {
      // 没有英文原文时只查「出现即错」的写法，不查 require。
      issues.push(...ruleIssues(rule, zh, false));
    }
  }

  for (const [pattern, latin, zhName] of UNTRANSLATED_ENTITY_LEAKS) {
    if (pattern.test(zh)) {
      issues.push({
        code: `untranslated-${latin}`,
        message: `译文中保留了英文原名「${latin}」，必须译成「${zhName}」。`,
      });
    }
  }

  return dedupeIssues(issues);
}

/** 中英对照质检：英文原文触发规则 + 中文纯扫，供 inspectTranslation 与校验脚本共用。 */
export function checkTranslationConsistency(
  enText: string,
  zhText: string,
): ZhQualityIssue[] {
  const en = enText ?? "";
  const zh = (zhText ?? "").trim();
  if (!zh) return [];

  const issues: ZhQualityIssue[] = [];
  for (const rule of CONSISTENCY_RULES) {
    if (rule.trigger) {
      if (!rule.trigger.test(en)) continue;
      issues.push(...ruleIssues(rule, zh, true));
    } else if (rule.zhContext) {
      if (!rule.zhContext.test(zh)) continue;
      issues.push(...ruleIssues(rule, zh, false));
    } else {
      issues.push(...ruleIssues(rule, zh, false));
    }
  }

  for (const [pattern, latin, zhName] of UNTRANSLATED_ENTITY_LEAKS) {
    if (pattern.test(zh)) {
      issues.push({
        code: `untranslated-${latin}`,
        message: `译文中保留了英文原名「${latin}」，必须译成「${zhName}」。`,
      });
    }
  }

  return dedupeIssues(issues);
}

/**
 * 译后质检：返回可读的中文原因，调用方可直接把这些原因回灌给模型要求修订。
 * 只做能确定性判断的检查，不做语义评价。
 */
export function inspectTranslation(
  enPayload: InspectPayload,
  zhPayload: InspectPayload,
): InspectResult {
  const reasons: string[] = [];

  const enParagraphs = (enPayload.paragraphs ?? []).filter((p) => (p ?? "").trim().length > 0);
  const zhParagraphs = (zhPayload.paragraphs ?? []).filter((p) => (p ?? "").trim().length > 0);

  if (zhParagraphs.length !== enParagraphs.length) {
    reasons.push(
      `段落数量不一致：原文 ${enParagraphs.length} 段，译文 ${zhParagraphs.length} 段，必须逐段对应且不增不减。`,
    );
  }

  if (!enPayload.title && !zhPayload.title) {
    // 标题可选，不检查。
  } else if ((zhPayload.title ?? "").trim().length === 0) {
    reasons.push("标题缺失，必须翻译标题。");
  } else {
    const zhTitle = (zhPayload.title ?? "").trim();
    const enTitle = (enPayload.title ?? "").trim();
    if (/[‘’]/.test(zhTitle)) {
      reasons.push("标题使用了英文单引号，请统一改成中文双引号“”。");
    }
    const lowerWords = zhTitle
      .match(/(?<![A-Za-z])[a-z]{3,}(?![A-Za-z])/g)
      ?.filter((w) => !LATIN_ALLOWLIST.has(w));
    if (lowerWords && lowerWords.length > 0) {
      reasons.push(`标题里有疑似未翻译的小写英文：${[...new Set(lowerWords)].slice(0, 4).join("、")}。`);
    }
    if (enTitle.length >= 55 && zhTitle.length < 12) {
      reasons.push("标题疑似信息缺失：原文较长但译文过短，必须完整翻译比分、进球者与原因等信息。");
    }
    if (/\d+\s*[-–—]\s*\d+/.test(enTitle) && !/\d+\s*[-–—]\s*\d+/.test(zhTitle)) {
      reasons.push("标题里的比分没有保留，必须带出比分。");
    }
  }

  zhParagraphs.forEach((paragraph, index) => {
    const text = paragraph.trim();
    if (text.length < 2) {
      reasons.push(`第 ${index + 1} 段为空或过短。`);
      return;
    }
    if (!CJK_RE.test(text)) {
      reasons.push(`第 ${index + 1} 段没有中文，仍是英文原文。`);
      return;
    }
    if (hasEnglishSentence(text)) {
      reasons.push(`第 ${index + 1} 段残留未翻译的英文句子。`);
    }
    if (hasResultAbbrev(text)) {
      reasons.push(`第 ${index + 1} 段残留 W/D/L 赛果缩写，必须写成「X胜Y平Z负」。`);
    }
    const lowerLeaks = text
      .match(/(?<![A-Za-z])[a-z]{4,}(?![A-Za-z])/g)
      ?.filter((w) => !LATIN_ALLOWLIST.has(w));
    if (lowerLeaks && lowerLeaks.length > 0) {
      reasons.push(`第 ${index + 1} 段有未翻译的小写英文词：${[...new Set(lowerLeaks)].slice(0, 4).join("、")}。`);
    }
    const opens = (text.match(/“/g) ?? []).length;
    const closes = (text.match(/”/g) ?? []).length;
    if (opens !== closes) {
      reasons.push(`第 ${index + 1} 段中文引号不成对（“ ${opens} 个， ” ${closes} 个）。`);
    }
    if (/\[[A-Za-z][A-Za-z0-9+ .-]{0,20}\]/.test(text)) {
      reasons.push(`第 ${index + 1} 段残留方括号英文标签。`);
    }
  });

  const latinLeaks = zhParagraphs
    .join("\n")
    .match(LATIN_WORD_RE)
    ?.filter((word) => !LATIN_ALLOWLIST.has(word));
  if (latinLeaks && latinLeaks.length > 0) {
    // 只提示，不判失败：专有名词偶尔会有需要保留的写法。
    const unique = [...new Set(latinLeaks)];
    if (unique.length > 3) {
      reasons.push(`译文里还有较多拉丁字母残留：${unique.slice(0, 6).join("、")}。`);
    }
  }

  // 同篇一致性 / 固定短语 / 已知错译：与 scripts/check-translation-quality.mjs 共用规则表。
  // 用整篇（标题 + 正文）比对，标题与正文的译名不一致也会被抓到。
  const enText = [enPayload.title ?? "", ...enParagraphs].join("\n");
  const zhText = [zhPayload.title ?? "", ...zhParagraphs].join("\n");
  for (const issue of checkTranslationConsistency(enText, zhText)) {
    reasons.push(issue.message);
  }

  return { ok: reasons.length === 0, reasons };
}

/* ------------------------------------------------------------------ *
 * 比分型标题：补回被吞掉的开头队名
 *
 * 「Como 1-0 AEK Athens: …」这类标题，模型常把「主队 + 比分」压成「1-0…」，
 * 把主队整个丢掉。这里只在译文以比分开头、且英文开头队名能确定中文时补回。
 * ------------------------------------------------------------------ */

const LEAD_SCORE_RE =
  /^\s*([A-Z][A-Za-z0-9'’.\-& ]{1,34}?)\s+(\d{1,2})\s*[-–—]\s*(\d{1,2})(?=$|\s|[：:，,])/;

export function restoreLeadingTeam(titleEn: string, titleZh: string): string {
  const en = (titleEn || "").trim();
  const zh = (titleZh || "").trim();
  if (!en || !zh) return zh;
  const m = en.match(LEAD_SCORE_RE);
  if (!m) return zh;
  const lead = m[1].trim();
  const zhLead = zhTeam(lead, "zh");
  if (!zhLead || !/^[\u4e00-\u9fff·]{2,8}$/.test(zhLead)) return zh;
  if (zh.includes(zhLead)) return zh;
  const score = `${m[2]}-${m[3]}`;
  if (!zh.startsWith(score)) return zh;
  return zhLead + zh;
}
