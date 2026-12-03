import { shortStarName } from "./starNames";
/**
 * 新闻/摘要中文化（英文 → 简体中文意译）。
 *
 * 只用一家翻译服务：B 站 Index-Translate（免 Key，OpenAI 兼容）。
 * 这样全站译文风格一致，不出现"这条像 DeepSeek、那条像小模型"的割裂。
 *
 * Server-only：读写 SQLite（`lib/db.ts`），只能从服务端组件/路由引用。
 *
 * 设计
 *  - 先查 `news_zh` 缓存（一页一次 SQL），只对 miss 的条目发请求。
 *  - 标题 20 条/批、段落 8 条/批；整批共享一个 deadline（标题 2.5s、摘要 3s），
 *    worker 在每次请求前检查 deadline，超时立即返回，绝不无限等上游。
 *  - 任何失败都吞掉并回退英文原文：翻译永远不能把可用的代理变成 502。
 *  - `TRANSLATE_STUB=1` 时用 `[zh] …` 占位（离线测试）；`INDEX_TRANSLATE=0`
 *    且没有 stub 时返回原文。
 *
 * Node 脚本注意：`scripts/translate-news.mjs` 通过 Node 类型擦除直接 import
 * 本文件，保持 erasable-TS（不用 enum/namespace）。
 */

import "server-only";

import { createHash } from "node:crypto";

import { getNewsZh, transaction, upsertNewsZh } from "./db";
import type { NewsZhInput, NewsZhRow } from "./db";
import { filterOverlappingEntries, glossaryPromptBlock, matchGlossaryForText } from "./footballGlossary";
import { checkSummaryEntities } from "./summaryEntityCheck";
import {
  summaryContextGlossaryLines,
  summaryContextPromptBlock,
} from "./summaryContext";
import type { TeamSummaryContext } from "./summaryContext";
import {
  fixKnownZhMistakes,
  inspectTranslation,
  postCleanZh,
  preCleanEn,
  protectProperNouns,
  restoreLeadingTeam,
  restoreProperNouns,
} from "./translateGuard";
import { ZHIPU_ENDPOINT, redactKey, zhipuConfig } from "./translateConfig";

export interface TranslateItem {
  id: string;
  title: string;
}

export interface LocalizableNews {
  id: string;
  title: string;
  [key: string]: unknown;
}

interface Translation {
  id: string;
  zh: string;
  /** 实际产出这条译文的引擎标记（写入缓存用）。 */
  model: string;
}

type Provider =
  | { kind: "zhipu"; label: "zhipu"; model: string }
  | { kind: "index"; label: "index-translate"; model: string; url: string }
  | { kind: "stub"; label: "stub"; model: "stub" };

/**
 * 智谱主力通道在缓存里的模型标记（换模型/改 prompt 时改这里即可让旧缓存失效）。
 *
 * Round 41-A：摘要改整批上下文翻译 → 从 `a2` bump 到 `b1`。摘要缓存是严格版本校验
 * （见 `isSummaryUsable`），旧「3 段 3 次独立请求 / 混引擎」的摘要会自动失效并按新链路重译；
 * 文章缓存仍保持宽松复用（见 `isUsable`），不会因这次 bump 全站重译。
 */
const ZHIPU_PROMPT_VERSION = "b1";

/** 上游一页 ≤ 20 条；一批发一页，命中缓存后零请求。 */
const BATCH_SIZE = 20;
/** 标题整批硬上限（页面等待预算）。 */
const TIME_BUDGET_MS = 3_000;
/** 段落更长，批量更小、预算略宽。 */
const SUMMARY_BATCH_SIZE = 8;
const SUMMARY_TIME_BUDGET_MS = 3_000;
/** 同时打出去的翻译请求数：单条 0.3–1 s，8 并发一页 3 轮内完成。 */
const CONCURRENCY = 8;
/** 单条译文的长度上限，防止上游返回长篇解释撑爆卡片。 */
const MAX_TITLE_CHARS = 120;
const MAX_SUMMARY_CHARS = 400;

/** Round 41-A：摘要整批翻译默认超时（一次请求翻完全部段，比逐条预算宽）。 */
const SUMMARY_BATCH_TIMEOUT_MS = 20_000;
/** 一批最多几段：一个球队的每日摘要固定 3 段，留余量但不无限放大请求。 */
const SUMMARY_BATCH_MAX_ITEMS = 6;

const INDEX_URL = "https://index-translate.bilibili.com/v1/chat/completions";
const INDEX_MODEL = "Index-Translate-2B";

/**
 * B 站通道的 prompt 版本。Round 41-A 起摘要走严格版本校验，bump 到 `p6` 让旧摘要失效；
 * 文章路径依旧宽松复用历史译文。
 */
const PROMPT_VERSION = "p6";

const GLOSSARY = [
  "Ballon d'Or=金球奖",
  "Nations League=欧国联",
  "cap（国家队）=出场次数",
  "clean sheet=零封",
  "derby=德比",
  "aggregate=两回合总比分",
  "leg=回合",
  "penalty shootout=点球大战",
  "transfer window=转会窗",
  "MLS=美职联",
  "Decision Day=常规赛收官日",
  "Supporters' Shield=支持者盾",
  "playoffs=季后赛",
].join("，");

const INDEX_TITLE_PROMPT = [
  "你是中文体育媒体的资深编辑，把英文足球新闻标题译成地道简体中文标题，读者是懂球的中文球迷。",
  "意译，按中文语序重组；标题要短、有信息量；不加引号或书名号；避免“其/被/使得/因素”这类翻译腔。",
  `术语用大陆通行译法：${GLOSSARY}。`,
  "球员、球队、赛事、国家名必须翻译成通行中文译名，禁止保留拉丁字母。",
  "引号必须成对：只用中文弯引号“”（不要用「」或英文直引号）。",
  "只输出标题本身，不要解释、不要编号、不要前缀。",
  "绝对不要在标题里加「注：…」「术语说明：…」这类括注，缩写直接换成中文全称。",
].join("\n");

const INDEX_SUMMARY_PROMPT = [
  "你是中文体育媒体的资深编辑，把英文足球资讯段落译成地道简体中文，读者是懂球的中文球迷。",
  "要求：",
  "1. 意译优先：按中文语序重组，句子长短交错；不逐词硬译，避免“其/被/使得/因素/进行”等翻译腔。",
  `2. 术语用大陆通行译法：${GLOSSARY}。`,
  "3. 人名、球队名、联赛名用通行中文名，不确定的也译成中文，禁止保留拉丁字母。",
  "4. 事实必须准确：球员、球队、比分、日期、伤停、数据不能改。",
  "5. 删掉平台引导语，例如“请使用 Chrome 浏览器观看视频”“通过 Sky Sports 应用关注比赛”“点击订阅”。",
  "6. 只输出译文本身：不要解释、不要前缀、不要分点、不要 Markdown。",
  "6b. 不要在译文里加「注：…」「术语说明：…」这类括注，缩写直接换成中文全称。",
  "6c. 专有名词必须翻译成通行中文译名（球员、球队、联赛、国家），禁止保留拉丁字母；引号必须成对，只用中文弯引号“”。",
  "示例：",
  "England captain Harry Kane is set to win his 126th England cap in the Nations League this week.",
  "→ 英格兰队长哈里·凯恩本周将在欧国联迎来第126次代表英格兰出场。",
].join("\n");

let warnedNoProvider = false;
let warnedFailure = false;
let warnedCacheWrite = false;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function warnNoProvider(): void {
  if (warnedNoProvider) return;
  warnedNoProvider = true;
  console.warn(
    "[translate] 翻译已关闭（INDEX_TRANSLATE=0 且未开 stub），标题/摘要保留英文",
  );
}

function warnFailure(err: unknown): void {
  if (warnedFailure) return;
  warnedFailure = true;
  console.warn(
    `[translate] 翻译失败，本次保留英文（后续失败不再重复记录）：${errorText(err)}`,
  );
}

function warnCacheWrite(err: unknown): void {
  if (warnedCacheWrite) return;
  warnedCacheWrite = true;
  console.warn(
    `[translate] 写入 news_zh 失败，翻译仅在本次响应中生效：${errorText(err)}`,
  );
}

/* ------------------------------------------------------------------ *
 * Provider（唯一：Index-Translate；stub 仅本地测试）
 * ------------------------------------------------------------------ */

/** B 站小模型通道（备用）；关闭时返回 null。 */
function indexProvider(): Provider | null {
  if (process.env.INDEX_TRANSLATE === "0") return null;
  return {
    kind: "index",
    label: "index-translate",
    // 带 prompt 版本：改文风后旧译文不再视为命中，会按新 prompt 重译。
    model: `${INDEX_MODEL}#${PROMPT_VERSION}`,
    url: process.env.INDEX_TRANSLATE_URL?.trim() || INDEX_URL,
  };
}

/**
 * 主通道选择：智谱 GLM-4-Flash（整篇 JSON 翻译，质量好）优先；
 * 没配 Key / 被禁用时自动回落到 B 站 Index-Translate。
 */
function resolveProvider(): Provider | null {
  // 显式 stub 优先：本地验证/离线文档里 TRANSLATE_STUB=1 必须真的不联网。
  if (process.env.TRANSLATE_STUB === "1") {
    return { kind: "stub", label: "stub", model: "stub" };
  }

  const zhipu = zhipuConfig();
  if (zhipu.enabled) {
    return {
      kind: "zhipu",
      label: "zhipu",
      model: `zhipu:${zhipu.model}#${ZHIPU_PROMPT_VERSION}`,
    };
  }

  return indexProvider();
}

/** 缓存行能否复用：同一平台、或任一引擎历史版本的译文都算命中。 */
function isUsable(row: NewsZhRow, provider: Provider | null): boolean {
  if (!provider || !row) return false;
  if (row.model === provider.model) return true;
  const model = row.model ?? "";
  // 老缓存（B 站各 prompt 版本）继续可用，避免切换主通道后全站标题瞬间变英文。
  return model.startsWith("zhipu:") || model.startsWith(`${INDEX_MODEL}#`);
}

/**
 * Round 41-A：摘要缓存比文章更严格——只认「当前引擎 + 当前 prompt 版本」。
 *
 * 旧版本会混入 B 站（无词表）与智谱多版本译文，同一篇文章因此出现多种译名。
 * 严格校验让旧摘要一次性失效，由新链路 / 预热任务按「整批上下文 + 术语表」重译。
 */
function isSummaryUsable(row: NewsZhRow, provider: Provider | null): boolean {
  if (!provider || !row) return false;
  if (row.model === provider.model) return true;
  // 智谱整批失败时写入的 B 站兜底行（当前 index 版本）必须能被读回，
  // 否则「整批降级 B 站」在页面上永远不生效，只会堆积死数据并反复重试。
  if (provider.kind === "stub") return false;
  const index = indexProvider();
  return Boolean(index && row.model === index.model);
}

/**
 * 读「当前版本」摘要缓存（供球队页与预热任务共用）。
 * 读缓存 <5ms；读失败按未命中处理，绝不抛错。
 */
export function readSummaryCache(ids: string[]): Map<string, string> {
  const out = new Map<string, string>();
  if (!Array.isArray(ids) || ids.length === 0) return out;
  try {
    const provider = resolveProvider();
    if (!provider) return out;
    for (const [id, row] of getNewsZh(ids)) {
      const title = row.title_zh?.trim();
      if (title && row.title_en && isSummaryUsable(row, provider)) out.set(id, cleanZh(title));
    }
  } catch {
    /* 缓存读失败按未命中处理，回退英文 */
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 单条翻译
 * ------------------------------------------------------------------ */

/** 原文里常见的平台引导语；整句命中就删掉，不要让它们出现在正文里。 */
const PROMO_RE =
  /(请使用.*浏览器|通过.*(App|app|应用|网站|官网).{0,30}(关注|观看|收听)|(点击|下载|扫码).{0,20}(App|app|应用|订阅)|关注.{0,20}(直播|比赛|我们)|订阅.{0,10}(频道|推送)|Chrome 浏览器|免费新闻通讯|注册即可|newsletter|订阅.{0,10}(资讯|简报)|(根据|来自).{0,20}SI FC|read the latest .{0,60}(news|analysis|insight))/;

/** 模型偶尔漏掉的赛事名，兜底换成中文（只补英文残留，不动已有中文）。 */
const TERM_FIXES: [RegExp, string][] = [
  [/Nations League/g, "欧国联"],
  [/Ballon d'Or/g, "金球奖"],
  [/Champions League/g, "欧冠"],
  [/Europa League/g, "欧联"],
  [/Premier League/g, "英超"],
  [/La Liga/g, "西甲"],
  [/Serie A/g, "意甲"],
  [/Bundesliga/g, "德甲"],
  [/Ligue 1/g, "法甲"],
  [/World Cup/g, "世界杯"],
];

/** 中日韩统一表意文字（含扩展 A）；用来判断“这段是中文/中文为主”。 */
const CJK_RE = /[\u3400-\u9fff]/;

/**
 * 拉丁词 → 中文的兜底替换表。
 *
 * 翻译模型对专名偶尔会「半翻半留」（曼城 Manchester City、德布劳内 De Bruyne），
 * 甚至把已有中文的音译名接上一个拉丁尾巴（德布劳yne）。这里按词边界兜底。
 *
 * `\b` 只认 ASCII 单词字符，`Mbappé` / `Bodø` 这种带变音字母的词会漏，所以统一用
 * 「前后不是拉丁字母」判断边界；长词（Bodø/Glimt、Inter Miami）必须排在短词前面。
 */
function latinTerm(pattern: string, zh: string): [RegExp, string] {
  return [new RegExp(`(?<![A-Za-zÀ-ÿ])${pattern}(?![A-Za-zÀ-ÿ])`, "gi"), zh];
}

const LATIN_TERMS: [RegExp, string][] = [
  // ── 赛事 ──（整段优先，避免 "UEFA Champions League" 被拆成两半）
  latinTerm("UEFA\\s+Champions\\s+League", "欧冠"),
  latinTerm("UEFA\\s+Europa\\s+League", "欧联"),
  latinTerm("Euro\\s+(20\\d{2})", "$1欧洲杯"),
  latinTerm("FA\\s+Cup", "足总杯"),
  latinTerm("League\\s+Cup|Carabao\\s+Cup", "联赛杯"),
  latinTerm("Copa\\s+del\\s+Rey", "国王杯"),
  latinTerm("Club\\s+World\\s+Cup", "世俱杯"),
  latinTerm("World\\s+Cup", "世界杯"),
  latinTerm("Champions\\s+League", "欧冠"),
  latinTerm("Europa\\s+League", "欧联"),
  latinTerm("Conference\\s+League", "欧协联"),
  latinTerm("Premier\\s+League", "英超"),
  latinTerm("La\\s+Liga", "西甲"),
  latinTerm("Bundesliga", "德甲"),
  latinTerm("Serie\\s+A", "意甲"),
  latinTerm("Ligue\\s+1", "法甲"),
  latinTerm("Nations\\s+League", "欧国联"),
  latinTerm("Ballon\\s+d[’']Or", "金球奖"),
  latinTerm("MLS", "美职联"),
  latinTerm("UEFA", "欧足联"),
  latinTerm("FIFA", "国际足联"),
  // ── 球员 ──
  latinTerm("De\\s+Bruyne", "德布劳内"),
  latinTerm("Haaland", "哈兰德"),
  latinTerm("Salah", "萨拉赫"),
  latinTerm("Mbapp[ée]", "姆巴佩"),
  latinTerm("Bellingham", "贝林厄姆"),
  latinTerm("Vin[ií]cius(?:\\s+(?:Jr\\.?|J[uú]nior))?", "维尼修斯"),
  latinTerm("Rodri", "罗德里"),
  latinTerm("Kane", "凯恩"),
  latinTerm("Messi", "梅西"),
  latinTerm("Neymar", "内马尔"),
  // ── 球队 ──（Inter Miami 必须在 Inter 之前）
  latinTerm("Inter\\s+Miami", "迈阿密国际"),
  latinTerm("Inter(?:\\s+(?:Milan|Milano))?", "国际米兰"),
  latinTerm("Bod[øo]\\s*/?\\s*Glimt", "博德闪耀"),
  latinTerm("Glimt", "博德闪耀"),
  latinTerm("Bod[øo]", "博德"),
  latinTerm("Man(?:chester)?\\s+City", "曼城"),
  latinTerm("Man(?:chester)?\\s+U(?:nited|td)", "曼联"),
  latinTerm("Tottenham(?:\\s+Hotspur)?", "热刺"),
  latinTerm("Spurs", "热刺"),
  latinTerm("Newcastle(?:\\s+United)?", "纽卡斯尔联"),
  latinTerm("Aston\\s+Villa", "阿斯顿维拉"),
  latinTerm("West\\s+Ham(?:\\s+United)?", "西汉姆联"),
  latinTerm("Crystal\\s+Palace", "水晶宫"),
  latinTerm("Wolverhampton(?:\\s+Wanderers)?|Wolves", "狼队"),
  latinTerm("Brighton(?:\\s+&\\s+Hove\\s+Albion)?", "布莱顿"),
  latinTerm("Arsenal", "阿森纳"),
  latinTerm("Liverpool", "利物浦"),
  latinTerm("Chelsea", "切尔西"),
  latinTerm("Real\\s+Madrid", "皇家马德里"),
  latinTerm("At(?:l[ée]tico|letico)\\s+Madrid", "马德里竞技"),
  latinTerm("Barcelona|Bar[cç]a", "巴塞罗那"),
  latinTerm("Bayern(?:\\s+M[uü]nchen)?", "拜仁慕尼黑"),
  latinTerm("Leverkusen", "勒沃库森"),
  latinTerm("Borussia\\s+Dortmund|Dortmund", "多特蒙德"),
  latinTerm("Juventus|Juve", "尤文图斯"),
  latinTerm("AC\\s+Milan", "AC米兰"),
  latinTerm("Napoli", "那不勒斯"),
  latinTerm("Roma", "罗马"),
  latinTerm("Lazio", "拉齐奥"),
  latinTerm("Sevilla", "塞维利亚"),
  latinTerm("Ajax", "阿贾克斯"),
  latinTerm("Benfica", "本菲卡"),
  latinTerm("Porto", "波尔图"),
  latinTerm("Celtic", "凯尔特人"),
  latinTerm("Rangers", "流浪者"),
  latinTerm("Flamengo", "弗拉门戈"),
  latinTerm("PSG|Paris\\s+Saint-Germain", "巴黎圣日耳曼"),
  latinTerm("Al\\s+Nassr", "利雅得胜利"),
  latinTerm("Al\\s+Hilal", "利雅得新月"),
  // ── 国家 ──
  latinTerm("England", "英格兰"),
  latinTerm("Scotland", "苏格兰"),
  latinTerm("Wales", "威尔士"),
  latinTerm("Spain", "西班牙"),
  latinTerm("Germany", "德国"),
  latinTerm("France", "法国"),
  latinTerm("Italy", "意大利"),
  latinTerm("Brazil", "巴西"),
  latinTerm("Argentina", "阿根廷"),
  latinTerm("Portugal", "葡萄牙"),
  latinTerm("Netherlands", "荷兰"),
  latinTerm("Belgium", "比利时"),
  latinTerm("Norway", "挪威"),
  latinTerm("Denmark", "丹麦"),
  latinTerm("Sweden", "瑞典"),
  latinTerm("Croatia", "克罗地亚"),
  latinTerm("Serbia", "塞尔维亚"),
  latinTerm("Poland", "波兰"),
  latinTerm("Ukraine", "乌克兰"),
  latinTerm("Turkey", "土耳其"),
  latinTerm("Morocco", "摩洛哥"),
  latinTerm("Egypt", "埃及"),
  latinTerm("Senegal", "塞内加尔"),
  latinTerm("Nigeria", "尼日利亚"),
  latinTerm("Ghana", "加纳"),
  latinTerm("Japan", "日本"),
  latinTerm("South\\s+Korea|Korea\\s+Republic", "韩国"),
  latinTerm("China", "中国"),
  latinTerm("Australia", "澳大利亚"),
  latinTerm("Mexico", "墨西哥"),
  latinTerm("United\\s+States|USA", "美国"),
  latinTerm("Canada", "加拿大"),
  latinTerm("Uruguay", "乌拉圭"),
  latinTerm("Colombia", "哥伦比亚"),
  latinTerm("Chile", "智利"),
];

/**
 * 中文译名被拉丁后缀截断的修复（词典命中不了整词，只能按「中文词干 + 拉丁尾巴」修）。
 * 例如“德布劳yne回归” → “德布劳内回归”。
 */
const MIXED_FIXES: [RegExp, string][] = [
  // 半译名：「博德/Glimt」「博德øya」都应是博德闪耀
  [/博德\s*\/\s*Glimt/gi, "博德闪耀"],
  [/博德\s*[øo]ya/gi, "博德闪耀"],
  // 中文词干 + 拉丁尾巴
  [/德布劳[A-Za-zÀ-ÿ·.]+/g, "德布劳内"],
  [/哈兰[A-Za-zÀ-ÿ·.]+/g, "哈兰德"],
  [/萨拉[A-Za-zÀ-ÿ·.]+/g, "萨拉赫"],
  [/姆巴[A-Za-zÀ-ÿ·.]+/g, "姆巴佩"],
  [/贝林[A-Za-zÀ-ÿ·.]+/g, "贝林厄姆"],
  [/维尼[A-Za-zÀ-ÿ·.]+/g, "维尼修斯"],
  [/罗德里[A-Za-zÀ-ÿ·.]+/g, "罗德里"],
];

/** 汉字里夹着的这些缩写是正常用法，兜底清理时保留。 */
const KEEP_LATIN = new Set([
  "XG",
  "VAR",
  "AC",
  "FC",
  "SC",
  "GK",
  "CF",
  "CB",
  "LB",
  "RB",
  "CM",
  "DM",
  "AM",
  "ST",
  "LW",
  "RW",
]);

/** 变音符字母（ø、ł、đ 等）：夹在中文里一律是机翻残渣，删掉。 */
const DIACRITIC_RE = /[øØłŁđĐ]/;

/**
 * 删除中文语境里的孤立拉丁残渣。
 *
 * 只处理「汉字直接夹着 2 个以上拉丁字母」的片段（如“博德ya队”），以及紧贴汉字的
 * 变音符字母；不动空格隔开的正常英文（xG、VAR 这类常用缩写走白名单），
 * 也不动整句英文（上游没翻译时保持原样更安全）。
 */
function stripResidualLatin(text: string): string {
  if (!CJK_RE.test(text)) return text;

  let out = text;

  if (DIACRITIC_RE.test(out)) {
    out = out.replace(
      /(?<=[\u3400-\u9fff])[øØłŁđĐ]+|[øØłŁđĐ]+(?=[\u3400-\u9fff])/g,
      "",
    );
  }

  // 译名后残留的英文所有格：“阿森纳's 主帅” → “阿森纳 主帅”。
  out = out.replace(/([\u3400-\u9fff])['’]s(?![A-Za-z])/g, "$1");

  return out.replace(
    /([\u3400-\u9fff])([A-Za-zÀ-ÿ]{2,})(?=[\u3400-\u9fff])/g,
    (whole: string, left: string, latin: string) =>
      KEEP_LATIN.has(latin.toUpperCase()) ? whole : left,
  );
}

/**
 * 正文兜底清洗：修「中文词干 + 拉丁尾巴」的半译名，把「中文/拉丁词」残渣替换成中文
 * （“博德/Glimt” → “博德闪耀” 的补充，词典没命中时至少保留中文那半），
 * 并删掉中文语境里的变音符字母（“博德øya” → “博德ya”）。
 *
 * 文章页渲染旧缓存正文时也会调用，保证上次翻译遗留的半中半英不会再显示。
 */
export function cleanBodyResidue(text: string): string {
  if (!text) return text;

  // 专名（裁判机构简称等）先整体换成占位符：下面的斜杠/半译名/拉丁残渣规则
  // 都按「紧贴汉字的拉丁串」清扫，多词专名（Pro Ref）会被逐 token 删掉。
  // 只有 protect 真正生效（原文不含 PUA 定界符）时才 restore，避免误还原。
  const guarded = protectProperNouns(text);
  const didProtect = guarded !== text;

  // 半译名先修（“博德/Glimt”“德布劳yne”这类中文词干 + 拉丁尾巴）。
  let out = didProtect ? guarded : text;
  for (const [re, zh] of MIXED_FIXES) out = out.replace(re, zh);

  // 「中文 + 斜杠 + 拉丁词（可含空格分隔的多个词）」：保留中文那半。
  out = out.replace(
    /([\u3400-\u9fff])\s*\/\s*[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9'’.-]*(?:\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9'’.-]*)*/g,
    "$1",
  );
  // 词典把斜杠两边都换成中文后可能出现「英超/英超」：去掉重复的一半。
  out = out.replace(/([\u3400-\u9fff]{2,8})\s*\/\s*\1/g, "$1");

  const cleaned = stripResidualLatin(out);
  return didProtect ? restoreProperNouns(cleaned) : cleaned;
}

/**
 *
 *  - 连续引号合并（““ → “， ”” → ”）；
 *  - 反向包裹纠正（”…” → “…”，只在句读边界纠正，避免误伤相邻两句引语）；
 *  - 中文语境里的英文直引号成对转中文弯引号；
 *  - 只有右引号时（“不算严重”），把第一个右引号当漏掉的左引号；
 *  - 最后逐字配对：句首落单的“删除，中段缺右引号的在句末补一个 ” ，句尾落单的”删除。
 *
 * 书名号《》、括号（）和省略号……一律不动。
 */
export function normalizeQuotes(input: string): string {
  if (!input) return input;
  let text = input;

  // 1) 连续重复引号先合并。
  text = text.replace(/“{2,}/g, "“").replace(/”{2,}/g, "”");

  // 2) 反向包裹纠正：”引用内容“ → “引用内容”。只认句首/句读后的右引号，
  //    否则「他说“A”，又说“B”」里的 ”，“ 会被误当成反向包裹。
  text = text.replace(
    /(^|[。！？；：，、\s])”([^“”]{1,500})“(?![\u3400-\u9fffA-Za-z0-9])/g,
    "$1“$2”",
  );

  if (CJK_RE.test(text)) {
    // 3) 中文语境里成对的英文直引号 → 中文弯引号（按出现顺序左右成对）。
    if (text.includes('"')) {
      let open = true;
      text = text.replace(/"/g, () => {
        const quote = open ? "“" : "”";
        open = !open;
        return quote;
      });
    }
    // 4) 直角引号「」成对时规整为“”。
    text = text.replace(/「([^「」]{1,500})」/g, "“$1”");
  }

  // 5) 一个左引号都没有、却有右引号（”不算严重”）：位于句首/句读后的第一个右引号
  //    多半是漏掉的左引号，换成左引号；夹在文字中间的不动（留给配对步骤清理）。
  if (!text.includes("“") && text.includes("”")) {
    const first = /(^|[。！？；：，、\s])”/.exec(text);
    if (first) {
      const at = first.index + first[1].length;
      text = text.slice(0, at) + "“" + text.slice(at + 1);
    }
  }

  // 6) 逐字配对：
  //    - 句首孤零零的 “（多半是上游截断/模型漏删）直接删；
  //    - 中段有左引号却缺右引号（“创造更多“美好回忆）在句末补一个右引号，
  //      这样打开引用的片段不会把后半句一直“罩”住；
  //    - 句尾孤零零的 ” 直接丢弃。
  let out = "";
  const opens: number[] = [];
  for (const ch of text) {
    if (ch === "“") {
      opens.push(out.length);
      out += ch;
    } else if (ch === "”") {
      if (opens.length > 0) {
        opens.pop();
        out += ch;
      }
    } else {
      out += ch;
    }
  }

  if (opens.length > 0) {
    // 位置 0 的开引号视为噪声删除，其余中段缺右引号的在句末补齐。
    const dangling = opens.filter((idx) => idx !== 0);
    if (dangling.length > 0) out += "”".repeat(dangling.length);

    const leading = opens.filter((idx) => idx === 0).sort((a, b) => b - a);
    if (leading.length > 0) {
      const chars = out.split("");
      for (const idx of leading) chars.splice(idx, 1);
      out = chars.join("");
    }
  }

  return out;
}

/** 去掉平台引导句、补术语、清理中英混排残渣，并收拾多余空格。 */
export function cleanZh(text: string): string {
  let out = text;

  // 半译名/中文词干 + 拉丁尾巴必须先修，否则后面的拉丁词表会把尾巴换成别的东西。
  for (const [re, zh] of MIXED_FIXES) out = out.replace(re, zh);
  for (const [re, zh] of LATIN_TERMS) out = out.replace(re, zh);
  for (const [re, zh] of TERM_FIXES) out = out.replace(re, zh);

  // 模型偶尔会把「术语说明」当正文塞进标题/摘要，例如
  // “…谈潜在曼联转会（注：术语说明：USMNT为美国国家男子足球队缩写；欧国联为欧国联…”。
  // 这类括注一律剥掉，标题里出现两个冒号基本就是这个情况。
  out = out.replace(
    /[（(]\s*(?:注|註|说明|說明|术语说明|術語說明)\s*[:：][^）)]*[）)]/g,
    "",
  );
  out = out.replace(/\s*(?:注|註|说明|說明)\s*[:：]\s*术语说明.*$/, "");
  // 括注没闭合（模型被 max_tokens 截断）时，从「（注…」一直砍到结尾
  out = out.replace(/[（(][^）)]*$/, (m) =>
    /注|说明|說明|术语|術語/.test(m) ? "" : m,
  );

  // 按句子切，整句是平台引导语就丢弃，避免残留“请使用 Chrome 浏览器……”
  const parts = out.split(/(?<=[。！？!?])/);
  const kept = parts.filter((part) => !PROMO_RE.test(part));
  out = kept.join("");

  // 「中文/拉丁词」残渣与夹在中文里的拉丁串：兜底清理（与文章页共用同一规则）。
  out = cleanBodyResidue(out);
  out = normalizeQuotes(out);
  // 与文章页共用同一批确定性纠错（拉米内→拉明、下半场一小时→第60分钟 等）。
  out = fixKnownZhMistakes(out);

  return shortStarName(out.replace(/\s+/g, " ").trim());
}

function normalizeZh(raw: string): string {
  let text = raw
    .replace(/^\s*(译文|翻译|中文)\s*[:：]\s*/i, "")
    .replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  text = cleanZh(text);

  // 翻译模型偶尔会回英文或半句话：没有汉字就当失败，宁可回退原文。
  return /[\u4e00-\u9fff]/.test(text) ? text : "";
}

async function callIndex(
  provider: Extract<Provider, { kind: "index" }>,
  text: string,
  prompt: string,
  timeoutMs: number,
): Promise<string> {
  const res = await fetch(provider.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: INDEX_MODEL,
      temperature: 0.2,
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: text },
      ],
    }),
    signal: AbortSignal.timeout(Math.max(1, Math.floor(timeoutMs))),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `${provider.label} HTTP ${res.status}${detail ? `: ${detail.slice(0, 120)}` : ""}`,
    );
  }

  const payload = (await res.json()) as {
    choices?: { message?: { content?: unknown } }[];
  };
  const raw = payload?.choices?.[0]?.message?.content;
  if (typeof raw !== "string") {
    throw new Error(`${provider.label} returned no completion`);
  }

  const zh = normalizeZh(raw);
  if (!zh) throw new Error(`${provider.label} returned a non-Chinese completion`);
  return zh;
}

/* ------------------------------------------------------------------ *
 * 智谱 GLM-4-Flash（主力通道）
 * ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 去掉模型爱套的 ```json 围栏。 */
function stripCodeFence(raw: string): string {
  return raw
    .replace(/^\s*```(?:json|JSON)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim();
}

/** 从可能带前后解释的文字里取出第一个完整 JSON 对象。 */
function extractJsonObject(raw: string): unknown | null {
  const text = stripCodeFence(raw);
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

/** 调用智谱 chat completions，返回原始文本。 */
async function callZhipuChat(
  messages: { role: "system" | "user"; content: string }[],
  timeoutMs: number,
  temperature = 0.15,
): Promise<string> {
  const cfg = zhipuConfig();
  if (!cfg.enabled) throw new Error("zhipu: 未配置 ZHIPU_API_KEY");

  const res = await fetch(ZHIPU_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature,
      messages,
    }),
    signal: AbortSignal.timeout(clamp(timeoutMs, 1_000, 60_000)),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    // 错误信息里绝不带明文 Key，只记脱敏尾号。
    throw new Error(
      `zhipu HTTP ${res.status} (key ${redactKey(cfg.apiKey)})${detail ? `: ${detail.slice(0, 120)}` : ""}`,
    );
    }

  const payload = (await res.json()) as {
    choices?: { message?: { content?: unknown } }[];
  };
  const raw = payload?.choices?.[0]?.message?.content;
  if (typeof raw !== "string" || !raw.trim()) {
    throw new Error("zhipu returned no completion");
  }
  return raw;
}

/** 动态术语注入：只把本文命中的词条追加到 prompt 末尾。 */
function glossaryInline(text: string): string {
  const block = glossaryPromptBlock(matchGlossaryForText(text));
  return block ? `\n\n本次原文命中的术语（必须照此翻译，不要自行改译）：\n${block}` : "";
}

const TITLE_SYSTEM_PROMPT_BASE = [
  "你是中文体育媒体的资深足球新闻编辑，把英文足球新闻标题译成地道简体中文标题，读者是懂球的中文球迷。",
  "意译，按中文语序重组；标题要短、有信息量；不加书名号。",
  "球员、球队、赛事、国家名必须统一译成大陆通行中文译名；除 Opta、xG、VAR、UCL 等通行拉丁缩写外，禁止保留拉丁字母。",
  "标题里的译名必须与正文、术语表一致，禁止自造另一种译名（同篇绝不混用「安东尼/安托尼」「拉明/拉米内」）。",
  "引号只用中文弯引号“”，必须成对。",
  "只输出标题本身：不要解释、不要编号、不要前缀、不要「注：」类括注。",
  "注意：winless 必须译「不胜」，绝不能译成「不败」；英式倒装（A, insists B）要按中文正序（B 坚持认为 A）。",
].join("\n");

const SUMMARY_SYSTEM_PROMPT_BASE = [
  "你是中文体育媒体的资深足球新闻编辑，把英文足球资讯段落译成地道简体中文，读者是懂球的中文球迷。",
  "意译优先：按中文语序重组，不逐词硬译，避免「其/被/使得/因素/进行」等翻译腔。",
  "事实必须准确：球员、球队、比分、日期、伤停、数据一律不能改，不能捏造原文没有的球队或人名。",
  "人名、球队、赛事、国家名用大陆通行中文译名；除 Opta、xG、VAR、UCL 等通行拉丁缩写外，禁止保留拉丁字母。",
  "同一篇里同一个球员/球队只能用一个中文译名，禁止混用「安东尼/安托尼」「萨巴/沙巴」「拉明/拉米内」等变体；Opta 是数据品牌，必须保留「Opta」，绝不能译成「欧宝体育」「奥塔」。",
  "足球时间短语固定译法：on the hour mark → 第60分钟（不是「下半场一小时后」）；on the stroke of half-time → 半场结束前；in the dying minutes → 最后阶段/终场前。",
  "删掉平台引导语（如「请使用 Chrome 浏览器观看」「订阅我们的 Newsletter」）。",
  "winless 必须译「不胜」，绝不能译成「不败」；引号只用成对的中文弯引号“”。",
  "只输出译文本身：不要解释、不要前缀、不要分点、不要 Markdown。",
].join("\n");

/**
 * Round 41-A：每日摘要「整批上下文翻译」专用提示词。
 *
 * 与单条 `SUMMARY_SYSTEM_PROMPT_BASE` 的区别：一次翻完整篇 3 段、输出严格 JSON、
 * 要求同篇译名统一，并能消费球队上下文与术语表。
 */
const SUMMARY_BATCH_SYSTEM_PROMPT = [
  "你是中文体育媒体的资深足球新闻编辑，把英文足球资讯摘要一次性译成地道简体中文，读者是懂球的中文球迷。",
  "输出格式（只输出 JSON，不要 Markdown 代码块、不要任何解释）：",
  '{"paragraphs": ["第一段中文", "第二段中文", "第三段中文"]}',
  "硬性要求：",
  "1. paragraphs 的段数与输入完全一致、顺序一一对应，不合并、不拆分、不增不减。",
  "2. 全篇译名 100% 统一：同一球员、球队、联赛从头到尾只用一种中文译名，首次选定后全篇沿用；禁止同一人出现多种译名（如「哲凯赖什/吉科雷斯」「马杜埃克/马杜克」）。",
  "3. 人名、球队、赛事、国家名一律用大陆通行中文译名；除 Opta、xG、VAR、UCL 等通行拉丁缩写外，禁止保留拉丁字母。",
  "4. 事实必须准确：球员、球队、比分、日期、伤停、数据一律不能改；绝不能捏造原文没有的球队或人名，也不能把 A 队的事写成 B 队。",
  "5. 上下文里的球队/对手/联赛只用于统一译名：原文没提到的内容绝不要硬塞进译文。",
  "6. 原文命中的术语表必须照表翻译，术语表译名优先于任何同名惯用译名（如 Gyökeres 必须用表里的写法）。",
  "7. 意译优先：按中文语序重组，避免「其/被/使得/因素/进行」等翻译腔；删掉平台引导语。",
  "8. 引号只用成对的中文弯引号“”；不要输出「注：」「术语说明：」类括注。",
  "9. winless 必须译「不胜」，绝不能译成「不败」；足球时间短语：on the hour mark → 第60分钟，on the stroke of half-time → 半场结束前，in the dying minutes → 最后阶段。",
].join("\n");

/** Round 41-A：拼「上下文 + 术语表」注入块；上下文实体译名优先，其余来自命中术语。 */
function summaryGlossaryBlock(texts: string[], context?: TeamSummaryContext): string {
  const entries = filterOverlappingEntries(
    matchGlossaryForText(
      [context?.teamEn ?? "", context?.leagueEn ?? "", context?.opponentEn ?? "", ...texts].join("\n"),
    ),
  );
  const block = glossaryPromptBlock(entries);
  const lines = [
    ...summaryContextGlossaryLines(context),
    ...(block ? block.split("\n") : []),
  ];
  const unique = [...new Set(lines)];
  return unique.length > 0 ? `\n\n本次原文命中的术语（必须照此翻译，不要自行改译）：\n${unique.join("\n")}` : "";
}

/**
 * 解析整批 JSON。任何一处不合规（段数不符/非中文字符串）整批判为失败，
 * 由调用方整批降级 B 站，绝不把半批结果混进缓存。
 */
function parseSummaryJson(raw: string, expected: number): string[] | null {
  const parsed = extractJsonObject(raw) as { paragraphs?: unknown } | null;
  const list = parsed?.paragraphs;
  if (!Array.isArray(list) || list.length !== expected) return null;
  const out = list.map((item) => (typeof item === "string" ? postCleanZh(item) : ""));
  return out.every((item) => /[\u3400-\u9fff]/.test(item)) ? out : null;
}

/** 智谱整批请求（可带上一版问题清单做一次修订）。 */
async function requestZhipuSummaryBatch(
  system: string,
  texts: string[],
  timeoutMs: number,
  reasons?: string[],
): Promise<string[] | null> {
  const revision =
    reasons && reasons.length > 0
      ? `\n\n【上一版译文的问题，必须逐条修正后重新输出完整 JSON】\n${reasons.map((r) => `- ${r}`).join("\n")}`
      : "";
  const raw = await callZhipuChat(
    [
      { role: "system", content: system + revision },
      { role: "user", content: JSON.stringify({ paragraphs: texts }) },
    ],
    timeoutMs,
  );
  return parseSummaryJson(raw, texts.length);
}

/** B 站兜底：逐段调用，但必须注入同一份上下文 + 术语表（此前完全没有术语表）。 */
async function translateSummariesWithIndex(
  provider: Extract<Provider, { kind: "index" }>,
  texts: string[],
  glossaryBlock: string,
  timeoutMs: number,
): Promise<string[]> {
  const prompt = INDEX_SUMMARY_PROMPT + glossaryBlock;
  const out: string[] = [];
  for (const text of texts) {
    out.push(await callIndex(provider, preCleanEn(text), prompt, timeoutMs));
  }
  return out;
}


/** 单条（标题/摘要）用智谱翻译。 */
async function callZhipuText(system: string, text: string, timeoutMs: number): Promise<string> {
  const source = preCleanEn(text);
  const raw = await callZhipuChat(
    [
      { role: "system", content: system + glossaryInline(source) },
      { role: "user", content: source },
    ],
    timeoutMs,
  );
  const zh = postCleanZh(stripCodeFence(raw));
  if (!/[\u4e00-\u9fff]/.test(zh)) {
    throw new Error("zhipu returned a non-Chinese completion");
  }
  return zh;
}

const ARTICLE_SYSTEM_PROMPT = [
  "你是中文体育媒体的资深足球新闻编辑。把整篇英文足球新闻一次性译成简体中文，输出 JSON。",
  "输出格式（只输出 JSON，不要 Markdown 代码块、不要任何解释）：",
  '{"title": "中文标题", "paragraphs": ["第一段中文", "第二段中文"]}',
  "硬性要求：",
  "1. paragraphs 的段数与原文完全一致，逐段对应，不合并、不拆分、不增不减。",
  "2. 标题独立翻译，不要用书名号，不要加「原标题」。",
  "3. 事实必须准确：球员、球队、比分、日期、伤停、数据不能改；绝不能捏造原文没有的球队或人名，也不能把球员误译成主教练。",
  "4. 英式倒装引语（A, insists B）按中文正序（B 坚持认为 A）。",
  "5. winless 必须译「不胜」，绝不能译「不败」。",
  "6. 全篇译名 100% 统一（正文与标题也必须一致）：同一球员/球队从头到尾只用一种译名，首次选定后全篇沿用；禁止同篇混用「安东尼」与「安托尼」、「拉明」与「拉米内」、「沙巴」与「萨巴」、「贝林厄姆」与「贝林根」等变体。",
  "7. 姓名、球队、赛事、国家一律译成大陆通行中文；除 Opta、xG、VAR、UCL 等通行拉丁缩写外不要保留拉丁字母；Opta 是数据源品牌，必须原样保留「Opta」，绝不能译成「欧宝体育」「奥塔」；不要输出「注：」「术语说明：」类括注。",
  "8. 引号只用成对的中文弯引号“”。",
  "9. 标题必须完整：比分（如 2-1）、进球者/关键球员、主客队、原因或转折都要带出来，绝不能只输出「队名 比分 队名」或截断半句。",
  "10. 队名必须译成中文（科莫、雷克瑟姆、雅典AEK 等）；只有 PSV、AEK、USMNT 这类通行缩写可以保留大写字母，绝不能出现小写英文单词。",
  "11. 足球时间短语固定译法：on the hour mark → 第60分钟（不是「下半场一小时后」「整点」）；on the stroke of half-time → 半场结束前；in the dying minutes → 最后阶段/终场前。",
  "12. 原文命中下方注入的术语表时，必须照术语表翻译，不得自行改译；术语表译名优先于任何同名惯用译名。",
].join("\n");

/** 整篇智谱翻译，返回原始结构（未质检）。 */
async function requestZhipuArticle(
  title: string,
  paragraphs: string[],
  timeoutMs: number,
  reasons?: string[],
): Promise<{ title: string; paragraphs: string[] }> {
  const sourceText = [title, ...paragraphs].join("\n");
  const userPayload = JSON.stringify(
    { title, paragraphs },
    null,
    0,
  );
  const revision = reasons && reasons.length > 0
    ? `\n\n【上一版译文的问题，必须逐条修正后重新输出完整 JSON】\n${reasons.map((r) => `- ${r}`).join("\n")}`
    : "";

  const raw = await callZhipuChat(
    [
      { role: "system", content: ARTICLE_SYSTEM_PROMPT + glossaryInline(sourceText) + revision },
      { role: "user", content: userPayload },
    ],
    timeoutMs,
  );

  const parsed = extractJsonObject(raw) as
    | { title?: unknown; paragraphs?: unknown }
    | null;
  if (!parsed || typeof parsed !== "object") {
    throw new Error("zhipu returned invalid JSON");
  }
  const zhTitle = typeof parsed.title === "string" ? parsed.title : "";
  const zhParagraphs = Array.isArray(parsed.paragraphs)
    ? parsed.paragraphs.map((p) => (typeof p === "string" ? p : ""))
    : [];
  if (zhParagraphs.length !== paragraphs.length) {
    throw new Error(
      `zhipu returned ${zhParagraphs.length} paragraphs, expected ${paragraphs.length}`,
    );
  }
  return { title: zhTitle, paragraphs: zhParagraphs };
}

/* ------------------------------------------------------------------ *
 * 整篇文章翻译（标题 + 正文一次请求）
 * ------------------------------------------------------------------ */

export interface ArticleTranslationInput {
  title: string;
  paragraphs: string[];
}

export interface ArticleTranslationResult {
  title: string;
  paragraphs: string[];
  provider: "zhipu" | "index" | "stub";
  ms: number;
}

/**
 * 一次请求把标题与正文整篇译完（同上下文，译名不会分裂）。
 *
 * - 智谱通道：JSON 输出 → 质检（`inspectTranslation`）→ 失败带原因再修订 1 次。
 * - 智谱不可用/失败：回落到 B 站小模型逐段翻译（保持整页可用，绝不 502）。
 * - 空段落原样保留，返回的数组长度与输入一致。
 */
export async function translateArticle(
  input: ArticleTranslationInput,
  opts?: { timeoutMs?: number },
): Promise<ArticleTranslationResult | null> {
  const started = Date.now();
  const provider = resolveProvider();
  if (!provider) {
    warnNoProvider();
    return null;
  }

  const title = preCleanEn(input.title ?? "");
  const source = (input.paragraphs ?? []).map((p) => preCleanEn(p ?? ""));

  // 只翻非空段落，保留原索引，最后写回原位。
  const indexes: number[] = [];
  const paragraphs: string[] = [];
  source.forEach((text, index) => {
    if (text.trim()) {
      indexes.push(index);
      paragraphs.push(text.trim());
    }
  });
  if (!title && paragraphs.length === 0) return null;

  if (provider.kind === "stub") {
    return {
      title: title ? `[zh] ${title}` : "",
      paragraphs: source.map((text) => (text ? `[zh] ${text}` : "")),
      provider: "stub",
      ms: Date.now() - started,
    };
  }

  if (provider.kind === "zhipu") {
    const cfg = zhipuConfig();
    const timeoutMs = clamp(opts?.timeoutMs ?? cfg.timeoutMs, 3_000, 60_000);
    try {
      let raw = await requestZhipuArticle(title, paragraphs, timeoutMs);
      const check = inspectTranslation(
        { title, paragraphs },
        { title: raw.title, paragraphs: raw.paragraphs },
      );
      if (!check.ok) {
        try {
          raw = await requestZhipuArticle(title, paragraphs, timeoutMs, check.reasons);
        } catch {
          // 修订失败就用第一版，下面仍会做确定性清洗。
        }
      }
      const cleaned = raw.paragraphs.map((p) => postCleanZh(p));
      const output = source.slice();
      indexes.forEach((originalIndex, i) => {
        output[originalIndex] = cleaned[i] ?? "";
      });
      return {
        title: postCleanZh(raw.title),
        paragraphs: output,
        provider: "zhipu",
        ms: Date.now() - started,
      };
    } catch (err) {
      // 主力通道挂了：日志只记一行（不含 Key），接着走备用通道。
      console.warn(`[translate] 智谱通道失败，降级 B 站：${errorText(err)}`);
    }
  }

  const fallback = indexProvider();
  if (!fallback || fallback.kind !== "index") return null;

  const deadline = Date.now() + clamp(opts?.timeoutMs ?? 20_000, 3_000, 60_000);

  let zhTitle = "";
  if (title) {
    const remaining = deadline - Date.now();
    if (remaining > 0) {
      try {
        zhTitle = await callIndex(
          fallback,
          title,
          TITLE_SYSTEM_PROMPT_BASE.replace(/\n/g, " "),
          Math.min(remaining, 8_000),
        );
      } catch {
        zhTitle = "";
      }
    }
  }

  const translated = await mapLimit(paragraphs, 6, async (text) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    try {
      const zh = await callIndex(
        fallback,
        text,
        SUMMARY_SYSTEM_PROMPT_BASE.replace(/\n/g, " "),
        Math.min(remaining, 10_000),
      );
      return zh;
    } catch {
      return null;
    }
  });

  if (translated.length === 0) return null;

  const output = source.slice();
  indexes.forEach((originalIndex, i) => {
    output[originalIndex] = postCleanZh(translated[i] ?? source[originalIndex] ?? "");
  });

  return {
    title: zhTitle,
    paragraphs: output,
    provider: "index",
    ms: Date.now() - started,
  };
}

/* ------------------------------------------------------------------ *
 * 批量翻译
 * ------------------------------------------------------------------ */

/** 小并发池；失败的条目返回 null，由调用方过滤，避免稀疏数组。 */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R | null>,
): Promise<R[]> {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const idx = cursor++;
      if (idx >= items.length) return;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);

  return out.filter((value): value is R => value !== null);
}

/**
 * 翻译一批。共享同一个 deadline：
 * 每轮开始前检查剩余时间，并把单条超时压到"这批还来得及"的额度内。
 */
async function translateBatch(
  provider: Provider,
  batch: TranslateItem[],
  deadline: number,
  mode: "title" | "summary",
): Promise<Translation[]> {
  if (provider.kind === "stub") {
    return batch.map((item) => ({ id: item.id, zh: `[zh] ${item.title}`, model: "stub" }));
  }

  const prompt = mode === "title" ? INDEX_TITLE_PROMPT : INDEX_SUMMARY_PROMPT;
  const system = mode === "title" ? TITLE_SYSTEM_PROMPT_BASE : SUMMARY_SYSTEM_PROMPT_BASE;
  const maxChars = mode === "title" ? MAX_TITLE_CHARS : MAX_SUMMARY_CHARS;
  const fallback = provider.kind === "zhipu" ? indexProvider() : null;

  return mapLimit(batch, CONCURRENCY, async (item) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;

    // 剩余时间里还要跑几轮（每轮 CONCURRENCY 条），把单条超时压到平均值。
    const waves = Math.ceil(batch.length / CONCURRENCY);
    const perItemMs = Math.max(700, Math.min(4_000, Math.floor(remaining / waves)));

    try {
      if (provider.kind === "zhipu") {
        const zh = await callZhipuText(system, item.title, Math.max(1_500, perItemMs));
        return { id: item.id, zh: zh.slice(0, maxChars), model: provider.model };
      }
      const zh = await callIndex(provider, preCleanEn(item.title), prompt, perItemMs);
      return { id: item.id, zh: zh.slice(0, maxChars), model: provider.model };
    } catch {
      // 主力通道单条失败 → 用备用通道兜这一条；都失败就不给译文（调用方保留英文）。
      if (fallback && fallback.kind === "index") {
        try {
          const zh = await callIndex(fallback, preCleanEn(item.title), prompt, perItemMs);
          return { id: item.id, zh: zh.slice(0, maxChars), model: fallback.model };
        } catch {
          return null;
        }
      }
      return null;
    }
  });
}

/**
 * Round 41-A：摘要「整批上下文翻译」。
 *
 * 一次请求翻完整篇（通常 3 段），带上球队/对手/联赛上下文 + 命中术语表；
 * 输出严格 JSON，整批解析失败 → 整批降级 B 站（B 站同样注入术语表）；
 * 智谱结果与 B 站兜底都要过 `inspectTranslation` + 实体一致性校验，
 * 不合格宁可保留英文也不写坏缓存（避免旧数据混引擎的老问题复发）。
 */
async function translateSummaryBatch(
  provider: Provider,
  batch: TranslateItem[],
  context: TeamSummaryContext | undefined,
  timeoutMs: number,
): Promise<Translation[]> {
  if (provider.kind === "stub") {
    return batch.map((item) => ({ id: item.id, zh: `[zh] ${item.title}`, model: "stub" }));
  }

  const texts = batch.map((item) => preCleanEn(item.title));
  const glossary = summaryGlossaryBlock(texts, context);
  const system = SUMMARY_BATCH_SYSTEM_PROMPT + summaryContextPromptBlock(context) + glossary;
  const asTranslations = (zhList: string[], model: string): Translation[] =>
    batch.map((item, i) => ({ id: item.id, zh: zhList[i].slice(0, MAX_SUMMARY_CHARS), model }));

  const qualityIssues = (zhList: string[]): string[] => [
    ...inspectTranslation({ paragraphs: texts }, { paragraphs: zhList }).reasons,
    ...checkSummaryEntities(texts, zhList, context).map((issue) => issue.message),
  ];

  const indexFallback = provider.kind === "zhipu" ? indexProvider() : provider;

  if (provider.kind === "zhipu") {
    try {
      const first = await requestZhipuSummaryBatch(system, texts, timeoutMs);
      if (first) {
        const issues = qualityIssues(first);
        if (issues.length === 0) return asTranslations(first, provider.model);
        // 一次修订机会：把确定性质检问题回灌给模型。
        const revised = await requestZhipuSummaryBatch(system, texts, timeoutMs, issues);
        if (revised && qualityIssues(revised).length === 0) {
          return asTranslations(revised, provider.model);
        }
      }
    } catch {
      // 整批失败（超时/HTTP/JSON）→ 整批判给 B 站，绝不逐条混引擎。
    }
  }

  if (!indexFallback || indexFallback.kind !== "index") return [];

  try {
    const zhList = await translateSummariesWithIndex(indexFallback, texts, glossary, timeoutMs);
    if (zhList.length !== texts.length) return [];
    const inspection = inspectTranslation({ paragraphs: texts }, { paragraphs: zhList });
    if (!inspection.ok) {
      // B 站小模型常见拉丁残留/翻译腔；只告警不拒绝（拒绝会导致用户永久看英文）。
      console.warn(`[translate] B 站摘要兜底 inspectTranslation 未通过（已接受）：${inspection.reasons.slice(0, 2).join("；")}`);
    }
    const issues = checkSummaryEntities(texts, zhList, context);
    const severe = issues.filter((issue) => issue.severe);
    if (severe.length > 0) {
      // 球队/比分张冠李戴：保留英文（宁缺毋滥），交给预热/下次访问重试。
      console.warn(`[translate] B 站摘要兜底实体校验未通过，保留英文：${severe.map((i) => i.message).join("；")}`);
      return [];
    }
    if (issues.length > 0) {
      // 个别术语漏译不整批拒绝：B 站能力有限，保留这份可读译文比回退英文更有价值。
      console.warn(`[translate] B 站摘要兜底存在术语漏译（已接受）：${issues.map((i) => i.message).join("；")}`);
    }
    return asTranslations(zhList, indexFallback.model);
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ *
 * 缓存读写
 * ------------------------------------------------------------------ */function cacheTranslations(rows: (NewsZhInput & { model?: string | null })[], fallbackModel: string): void {
  if (rows.length === 0) return;
  try {
    transaction(() => {
      for (const row of rows) upsertNewsZh({ ...row, model: row.model ?? fallbackModel });
    });
  } catch (err) {
    warnCacheWrite(err);
  }
}

/* ------------------------------------------------------------------ *
 * 标题
 * ------------------------------------------------------------------ */

export async function translateTitles(
  items: { id: string; title: string }[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();

  try {
    const wanted = new Map<string, string>();
    for (const item of items) {
      if (!item || typeof item.id !== "string" || typeof item.title !== "string") continue;
      const id = item.id.trim();
      const title = item.title.trim();
      if (!id || !title || wanted.has(id)) continue;
      wanted.set(id, title);
    }
    if (wanted.size === 0) return out;

    const provider = resolveProvider();
    const cached = getNewsZh([...wanted.keys()]);

    for (const [id, title] of wanted) {
      const row = cached.get(id);
      if (row && row.title_en === title && isUsable(row, provider)) {
        out.set(id, restoreLeadingTeam(title, cleanZh(row.title_zh)));
      }
    }

    const missing: TranslateItem[] = [];
    for (const [id, title] of wanted) {
      if (!out.has(id)) missing.push({ id, title });
    }

    if (!provider) {
      if (missing.length > 0) warnNoProvider();
      return out;
    }
    if (missing.length === 0) return out;

    const deadline = Date.now() + TIME_BUDGET_MS;

    for (let i = 0; i < missing.length; i += BATCH_SIZE) {
      if (deadline - Date.now() <= 0) break;

      const batch = missing.slice(i, i + BATCH_SIZE);
      let fresh: Translation[];
      try {
        fresh = await translateBatch(provider, batch, deadline, "title");
      } catch (err) {
        warnFailure(err);
        break;
      }

      const accepted: NewsZhInput[] = [];
      for (const translation of fresh) {
        const titleEn = wanted.get(translation.id);
        if (!titleEn) continue;
        const zhFixed = restoreLeadingTeam(titleEn, translation.zh);
        out.set(translation.id, zhFixed);
        accepted.push({
          id: translation.id,
          title_en: titleEn,
          title_zh: zhFixed,
          model: translation.model,
        });
      }

      if (accepted.length > 0) cacheTranslations(accepted, provider.model);
    }

    return out;
  } catch (err) {
    warnFailure(err);
    return out;
  }
}

/**
 * `lang=zh` 时把 `title` 换成中文意译；其它语言与任何失败返回原数组。
 *
 * 形状保持不变：上游额外字段原样带过去，id 不变，顺序不变。
 */
export async function localizeNews<T extends { id: string; title: string }>(
  items: T[],
  lang: string,
): Promise<T[]> {
  if (lang !== "zh" || !Array.isArray(items) || items.length === 0) return items;

  const zh = await translateTitles(
    items.map((item) => ({ id: item.id, title: item.title })),
  );
  if (zh.size === 0) return items;

  return items.map((item) => {
    const translated = zh.get(item.id);
    return translated ? { ...item, title: translated } : item;
  });
}

export interface TranslateParagraph {
  id: string;
  text: string;
}

/** 段落缓存 id：同一段英文只翻一次，换队/换页命中同一行。 */
export function summaryId(text: string): string {
  return "sum:" + createHash("sha1").update(text).digest("hex");
}

/**
 * 意译一段英文资讯（球队页「每日摘要」等），带 news_zh 缓存。
 *
 * 与标题共用缓存表与 provider，但用更长的提示词、更小的批量；
 * 失败时返回空 Map，调用方保留英文原文。
 */
export async function translateParagraphs(
  items: TranslateParagraph[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();

  try {
    const wanted = new Map<string, string>();
    for (const item of items ?? []) {
      if (!item || typeof item.id !== "string" || typeof item.text !== "string") continue;
      const id = item.id.trim();
      const text = item.text.trim();
      if (!id || !text || wanted.has(id)) continue;
      wanted.set(id, text);
    }
    if (wanted.size === 0) return out;

    const provider = resolveProvider();
    const cached = getNewsZh([...wanted.keys()]);

    for (const [id, text] of wanted) {
      const row = cached.get(id);
      if (row && row.title_en === text && isUsable(row, provider)) {
        out.set(id, cleanZh(row.title_zh));
      }
    }

    const missing: TranslateItem[] = [];
    for (const [id, text] of wanted) {
      if (!out.has(id)) missing.push({ id, title: text });
    }

    if (!provider) {
      if (missing.length > 0) warnNoProvider();
      return out;
    }
    if (missing.length === 0) return out;

    const deadline = Date.now() + SUMMARY_TIME_BUDGET_MS;

    for (let i = 0; i < missing.length; i += SUMMARY_BATCH_SIZE) {
      if (deadline - Date.now() <= 0) break;

      const batch = missing.slice(i, i + SUMMARY_BATCH_SIZE);
      let fresh: Translation[];
      try {
        fresh = await translateBatch(provider, batch, deadline, "summary");
      } catch (err) {
        warnFailure(err);
        break;
      }

      const accepted: NewsZhInput[] = [];
      for (const translation of fresh) {
        const source = wanted.get(translation.id);
        if (!source) continue;
        out.set(translation.id, translation.zh);
        accepted.push({
          id: translation.id,
          title_en: source,
          title_zh: translation.zh,
          model: translation.model,
        });
      }

      if (accepted.length > 0) cacheTranslations(accepted, provider.model);
    }

    return out;
  } catch (err) {
    warnFailure(err);
    return out;
  }
}

/**
 * Round 41-A：球队「每日摘要」的整批上下文翻译入口。
 *
 * - `items` 是一篇摘要的全部段落（通常 3 段），一次请求翻完，同篇译名统一；
 * - `context` 提供球队/对手/联赛译名（见 `lib/summaryContext.ts`），可缺省；
 * - 命中「当前版本」缓存直接返回；未命中才请求，失败返回空 Map（调用方保留英文）。
 *
 * 供 `NewsSummary` 的后台补译与 `/api/news/prefetch` 的预热任务共用。
 */
export async function translateSummaries(
  items: TranslateParagraph[],
  context?: TeamSummaryContext,
  opts?: { timeoutMs?: number; deadlineMs?: number },
): Promise<Map<string, string>> {
  const out = new Map<string, string>();

  try {
    const wanted = new Map<string, string>();
    for (const item of items ?? []) {
      if (!item || typeof item.id !== "string" || typeof item.text !== "string") continue;
      const id = item.id.trim();
      const text = item.text.trim();
      if (!id || !text || wanted.has(id)) continue;
      wanted.set(id, text);
    }
    if (wanted.size === 0) return out;

    const provider = resolveProvider();
    const cached = getNewsZh([...wanted.keys()]);

    for (const [id, text] of wanted) {
      const row = cached.get(id);
      if (row && row.title_en === text && isSummaryUsable(row, provider)) {
        out.set(id, cleanZh(row.title_zh));
      }
    }

    const missing: TranslateItem[] = [];
    for (const [id, text] of wanted) {
      if (!out.has(id)) missing.push({ id, title: text });
    }

    if (!provider) {
      if (missing.length > 0) warnNoProvider();
      return out;
    }
    if (missing.length === 0) return out;

    const baseTimeoutMs = clamp(opts?.timeoutMs ?? SUMMARY_BATCH_TIMEOUT_MS, 1_000, 60_000);
    const deadlineMs = opts?.deadlineMs ?? Number.POSITIVE_INFINITY;

    for (let i = 0; i < missing.length; i += SUMMARY_BATCH_MAX_ITEMS) {
      const remaining = deadlineMs - Date.now();
      if (remaining <= 0) break;
      const timeoutMs = clamp(Math.min(baseTimeoutMs, remaining), 1_000, 60_000);
      const batch = missing.slice(i, i + SUMMARY_BATCH_MAX_ITEMS);
      let fresh: Translation[];
      try {
        fresh = await translateSummaryBatch(provider, batch, context, timeoutMs);
      } catch (err) {
        warnFailure(err);
        break;
      }

      const accepted: NewsZhInput[] = [];
      for (const translation of fresh) {
        const source = wanted.get(translation.id);
        if (!source) continue;
        out.set(translation.id, translation.zh);
        accepted.push({
          id: translation.id,
          title_en: source,
          title_zh: translation.zh,
          model: translation.model,
        });
      }

      if (accepted.length > 0) cacheTranslations(accepted, provider.model);
    }

    return out;
  } catch (err) {
    warnFailure(err);
    return out;
  }
}