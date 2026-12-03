/**
 * Hoofoot.net 高光集锦来源适配器（比赛详情页「集锦」入口）。
 *
 * 设计要点（2026-11 实测 hoofoot.net）：
 *  - 列表页 `https://hoofoot.net/full-matches/` 是服务端渲染的静态 HTML（约 1.3MB），
 *    180 张卡片全部在 HTML 里（客户端只是用 JS 分页把一部分加 `hidden`），
 *    不需要 cookie / JS，也没有 `?page=` 分页请求。
 *  - 列表页卡片底部的 CTA 是唯一可靠的「有视频 / 无视频」信号：
 *      有视频 → 文案 `Highlights`（播放图标，青色渐变胶囊）
 *      无视频 → 文案 `View Details`（右箭头，描边胶囊）
 *    详情页（有视频）会额外带 `VideoObject` JSON-LD，但抓详情页要多 400KB/次网络，
 *    且本模块没用到详情页里的任何字段，所以一律不抓详情页。
 *  - 详情页的播放器在第三方 host（`hoofoot.thertstv.com`），实测响应头
 *    `x-frame-options: SAMEORIGIN`，跨域 iframe 会被浏览器拦死，因此**不返回
 *    embedUrl**，只返回 hoofoot 原页 `pageUrl` 做外链跳转；`thumbnailUrl` 用详情页
 *    `og:image` 的固定规律从列表页 URL 推导（`/full-matches/…/` → `/og/….png`），
 *    不需要额外请求。
 *  - 匹配「宁缺毋滥」：只匹配已完赛 + 有视频的卡片；主客队两侧都要命中（精确或
 *    别名归一同值），日期用开球时间做 ±1 天容错；多个候选分数相同时直接放弃。
 *  - 缓存 / 节流：结果写 SQLite（正负缓存都由 TTL 控制）；列表页解析结果做进程内
 *    缓存（7 分钟）；任意两次 hoofoot 外网请求间隔 ≥20 秒；单次 fetch 6 秒超时；
 *    任何异常都静默返回 `NO_HIGHLIGHT`，绝不 throw、绝不阻塞比赛详情页。
 *  - Round 43：比赛结束后 24h 内，负缓存不再死等 6h，而是每小时主动重查一次
 *    （由 `/api/news/prefetch` 的 20 分钟 cron 驱动，复用 `refreshMatchHighlights()`
 *    同一套查询 / 节流 / 写缓存路径）；查到集锦立即停止轮询，超过 24h 回落到 6h
 *    被动负缓存。候选每轮从 `match_highlights` + `matches` 派生：无新表、无进程
 *    内存队列，重启自动恢复。
 *  - 两个入口（Round 30 拆分，比赛详情页首字节路径不再等外网）：
 *      `lookupHighlightsCache()` 只读内存 + SQLite，毫秒返回，绝不打外网；
 *      `refreshMatchHighlights()` 后台刷新（挂在 Next `after()` / fire-and-forget 上），
 *      抓列表 → 匹配 → 写回缓存，永不 throw；
 *    `getMatchHighlights()` 保留给可以同步等结果的路由（`/api/highlights`）。
 */
import {
  getMatchHighlightRow,
  listHighlightPollRows,
  upsertMatchHighlightRow,
} from "../db";
import type { HighlightPollRow } from "../db";
import { NO_HIGHLIGHT } from "../highlights";
import type { HighlightQuery, HighlightResult } from "../highlights";

/* ------------------------------------------------------------------ *
 * 常量
 * ------------------------------------------------------------------ */

const HOOFOOT_ORIGIN = "https://hoofoot.net";
const HOOFOOT_LIST_URL = `${HOOFOOT_ORIGIN}/full-matches/`;

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** 单次外网请求超时（服务器内存 1.8GB，慢响应直接放弃，不拖住比赛详情页）。 */
const FETCH_TIMEOUT_MS = 6_000;

/** 任意两次 hoofoot 外网请求的最小间隔（全局进程内节流）。 */
const MIN_REQUEST_GAP_MS = 20_000;

/** 列表页解析结果的进程内缓存 TTL。 */
const LIST_CACHE_TTL_MS = 7 * 60_000;

/** 列表页原始 HTML 超过该大小就不缓存（1.3MB 实测，留一倍余量）。 */
const LIST_CACHE_MAX_BYTES = 2 * 1024 * 1024;

/** 命中缓存：比赛结束 ≤24h（用开球时间近似）→ 45 分钟。 */
const TTL_RECENT_MS = 45 * 60_000;

/** 命中缓存：结束 >24h 或无法判断结束时间 → 30 天。 */
const TTL_ARCHIVE_MS = 30 * 24 * 60 * 60_000;

/** 负缓存（没有可选集锦）：6 小时，避免每次打开页面都打外网。 */
const TTL_NEGATIVE_MS = 6 * 60 * 60_000;

/**
 * 比赛结束近似时刻：开球 + 2 小时（含伤停 / 加时余量，比真实结束时间偏早，
 * 让主动轮询尽早开始）。沿用比赛结束时间的近似口径。
 */
const MATCH_END_APPROX_MS = 2 * 60 * 60_000;

/** 负缓存主动轮询：每场每小时重查一次（Round 43）。 */
const HIGHLIGHT_POLL_INTERVAL_MS = 60 * 60_000;

/** 负缓存主动轮询窗口：近似结束时刻之后 24 小时。 */
const HIGHLIGHT_POLL_WINDOW_MS = 24 * 60 * 60_000;

/**
 * 轮询窗口内的负缓存 TTL：1 小时。
 * 与轮询间隔一致 —— 用户访问时看到的负缓存不会比主动轮询更新，避免「缓存说
 * fresh、后台却还在重查」的重复外网请求。
 */
const TTL_NEGATIVE_RECENT_MS = 60 * 60_000;

/** 结果级内存缓存最多保留多少场比赛（详情页每次只读一场，512 已足够）。 */
const RESULT_MEMORY_MAX = 512;

/** 队名精确（同名归一）3 分、别名归一同值 2 分；日期同日 2 分、差 1 天 1 分。 */
const TIER_EXACT = 3;
const TIER_ALIAS = 2;
const DATE_SAME_DAY = 2;
const DATE_NEAR_DAY = 1;

/**
 * 最低匹配分。6 分 = 至少一侧完全精确 + 另一侧命中 + 日期同日/相邻，或两侧都
 * 走别名但正好同一天；低于该分的候选一律放弃（宁缺毋滥）。
 */
const MIN_MATCH_SCORE = 6;

const DAY_MS = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ *
 * 类型
 * ------------------------------------------------------------------ */

/** 列表页解析出来的一张比赛卡片（只保留匹配 / 展示需要的字段）。 */
type HoofootEntry = {
  /** 详情页绝对 URL（即 `pageUrl`） */
  pageUrl: string;
  /** 详情页 og:image 推导出来的封面图 */
  thumbnailUrl: string;
  /** 主队名（列表页展示名，已解 HTML 实体） */
  homeName: string;
  /** 客队名 */
  awayName: string;
  /** 联赛 / 杯赛名（徽标文案，可能为 null） */
  leagueName: string | null;
  /** 卡片日期（UTC 天序号，用于 ±1 天匹配） */
  dayIndex: number;
  /** 卡片 CTA 是 `Highlights`（有视频）而非 `View Details`（无视频） */
  hasVideo: boolean;
};

/** 匹配候选：分数越高越可信。 */
type MatchCandidate = {
  entry: HoofootEntry;
  score: number;
};

/* ------------------------------------------------------------------ *
 * 进程内状态（列表缓存 / 请求节流）
 * ------------------------------------------------------------------ */

let listCache: { at: number; entries: HoofootEntry[] } | null = null;
let listInflight: Promise<HoofootEntry[] | null> | null = null;
/** 上一次真正发出 hoofoot 外网请求的时间戳（ms）。 */
let lastRequestAt = 0;

/** 结果级内存缓存：matchId → 最近一次落库的结果（详情页首字节少读一次 SQLite）。 */
const resultMemory = new Map<string, { at: number; result: HighlightResult }>();

/** 后台刷新单飞：同一场比赛同时只允许一个刷新任务在跑。 */
const refreshInflight = new Map<string, Promise<void>>();

/**
 * 取列表页解析结果：
 *  - 内存缓存新鲜 → 直接用（不打外网）；
 *  - 缓存过期 → 串行拉一次（同一时刻只允许一个 fetch，其余调用共享同一个 promise）；
 *  - 距上次外网请求不足 20 秒 → 不再发请求：有 15 分钟内的旧缓存就降级用旧缓存，
 *    否则返回 null（调用方静默 NO_HIGHLIGHT）。
 *
 * 返回 `fresh: false` 表示数据来自降级旧缓存，此时不要写负缓存（可能已经过时）。
 */
async function getListEntries(): Promise<{
  entries: HoofootEntry[];
  fresh: boolean;
} | null> {
  const cached = listCache;
  if (cached && Date.now() - cached.at <= LIST_CACHE_TTL_MS) {
    return { entries: cached.entries, fresh: true };
  }

  if (!listInflight) {
    if (Date.now() - lastRequestAt < MIN_REQUEST_GAP_MS) {
      if (cached && Date.now() - cached.at <= LIST_CACHE_TTL_MS * 2) {
        return { entries: cached.entries, fresh: false };
      }
      return null;
    }
    lastRequestAt = Date.now();
    listInflight = fetchListEntries().finally(() => {
      listInflight = null;
    });
  }

  const entries = await listInflight;
  if (entries && entries.length > 0) {
    return { entries, fresh: true };
  }
  // 网络失败：15 分钟内的旧数据比「没有集锦」更接近事实，但不写负缓存。
  if (cached && Date.now() - cached.at <= LIST_CACHE_TTL_MS * 2) {
    return { entries: cached.entries, fresh: false };
  }
  return null;
}

/** 拉取并解析列表页；失败返回 null（绝不 throw）。 */
async function fetchListEntries(): Promise<HoofootEntry[] | null> {
  const controller = new AbortController();
  const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
    controller.abort();
  }, FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(HOOFOOT_LIST_URL, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
      },
      // 比赛详情页是 ISR（revalidate=30）静态路由，这里若用 no-store 会让 Next
      // 报「Page changed from static to dynamic at runtime」并吞掉整块渲染。
      // 用 fetch 级 revalidate（5 分钟）既能参与静态生成，又与模块内 SQLite/内存缓存叠加。
      next: { revalidate: 300 },
      redirect: "follow",
      signal: controller.signal,
    });
    if (!response.ok) {
      console.warn(`[hoofoot] list responded ${response.status}`);
      return null;
    }
    const html = await response.text();
    if (!html) {
      console.warn("[hoofoot] list returned an empty body");
      return null;
    }
    const entries = parseListPage(html);
    if (entries.length === 0) {
      // 页面结构变了（或 Cloudflare 拦了）：本次放弃，不写负缓存、不覆盖旧缓存。
      console.warn("[hoofoot] list page parsed 0 match cards");
      return null;
    }
    if (html.length <= LIST_CACHE_MAX_BYTES) {
      // 缓存的是解析结果（约 30KB），远小于原始 HTML，但依旧按 2MB 上限做守卫。
      listCache = { at: Date.now(), entries };
    }
    return entries;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[hoofoot] list fetch failed: ${reason}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * 列表页解析
 * ------------------------------------------------------------------ */

/** 卡片起始标签：`<div class="pagination-item">` / `… pagination-item hidden">`。 */
const CARD_START_RE = /<div[^>]*class="[^"]*\bpagination-item\b[^"]*"[^>]*>/gi;
const CARD_HREF_RE = /href="(\/full-matches\/[^"]+)"/i;
const CARD_TITLE_RE = /<h3[^>]*>([\s\S]*?)<\/h3>/i;
const CARD_LEAGUE_RE =
  /<span[^>]*class="[^"]*uppercase[^"]*"[^>]*>([\s\S]*?)<\/span>/i;
/** CTA 文案：有视频 = `Highlights`，无视频 = `View Details`。 */
const CARD_VIDEO_CTA_RE = />\s*Highlights\s*<\/span>/;
const CARD_DETAILS_CTA_RE = />\s*View Details\s*<\/span>/;
/** 卡片标题：`<home> vs <away> Highlights - November 24, 2026`。 */
const CARD_TITLE_PARSE_RE =
  /^(.*?)\s+Highlights\s*-\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s*$/;

const MONTH_INDEX: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};

function stripTags(input: string): string {
  return input.replace(/<[^>]*>/g, "");
}

function decodeEntities(input: string): string {
  return input.replace(
    /&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (match: string, entity: string) => {
      if (entity.charAt(0) === "#") {
        const hex = entity.charAt(1) === "x" || entity.charAt(1) === "X";
        const code = hex
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
      return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    },
  );
}

/** 把 Y/M/D 换算成 UTC 天序号（用于 ±1 天比较）。 */
function toDayIndex(year: number, monthIndex: number, day: number): number {
  return Math.floor(Date.UTC(year, monthIndex, day) / DAY_MS);
}

function parseCardDate(
  monthName: string,
  day: number,
  year: number,
): number | null {
  const monthIndex = MONTH_INDEX[monthName.toLowerCase()];
  if (
    monthIndex === undefined ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100
  ) {
    return null;
  }
  return toDayIndex(year, monthIndex, day);
}

function toPageUrl(href: string): string {
  return href.startsWith("/") ? `${HOOFOOT_ORIGIN}${href}` : href;
}

/** 详情页 og:image 固定规律：`/full-matches/<league>/<slug>/` → `/og/<league>/<slug>.png`。 */
function toThumbnailUrl(pageUrl: string): string {
  const og = pageUrl.replace("/full-matches/", "/og/").replace(/\/+$/, "");
  return og.endsWith(".png") ? og : `${og}.png`;
}

/** 解析列表页 HTML，返回所有卡片；解析不出任何卡片说明页面结构变了。 */
function parseListPage(html: string): HoofootEntry[] {
  const starts: { index: number; length: number }[] = [];
  CARD_START_RE.lastIndex = 0;
  let match = CARD_START_RE.exec(html);
  while (match) {
    starts.push({ index: match.index, length: match[0].length });
    match = CARD_START_RE.exec(html);
  }

  const entries: HoofootEntry[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < starts.length; i += 1) {
    const from = starts[i].index + starts[i].length;
    const to = i + 1 < starts.length ? starts[i + 1].index : html.length;
    const card = html.slice(from, to);

    const href = CARD_HREF_RE.exec(card)?.[1];
    if (!href || !href.includes("-highlights-")) continue;

    const rawTitle = CARD_TITLE_RE.exec(card)?.[1];
    if (!rawTitle) continue;
    const title = decodeEntities(stripTags(rawTitle)).trim();
    const parsed = CARD_TITLE_PARSE_RE.exec(title);
    if (!parsed) continue;

    const teamsPart = parsed[1].trim();
    const vsAt = teamsPart.toLowerCase().indexOf(" vs ");
    if (vsAt <= 0) continue;
    const homeName = teamsPart.slice(0, vsAt).trim();
    const awayName = teamsPart.slice(vsAt + 4).trim();
    if (!homeName || !awayName) continue;

    const dayIndex = parseCardDate(
      parsed[2],
      Number.parseInt(parsed[3], 10),
      Number.parseInt(parsed[4], 10),
    );
    if (dayIndex == null) continue;

    const pageUrl = toPageUrl(href);
    if (seen.has(pageUrl)) continue;
    seen.add(pageUrl);

    const leagueHtml = CARD_LEAGUE_RE.exec(card)?.[1];
    const leagueName = leagueHtml
      ? decodeEntities(stripTags(leagueHtml)).trim() || null
      : null;

    const videoCta = CARD_VIDEO_CTA_RE.test(card);
    const detailsCta = !videoCta && CARD_DETAILS_CTA_RE.test(card);

    entries.push({
      pageUrl,
      thumbnailUrl: toThumbnailUrl(pageUrl),
      homeName,
      awayName,
      leagueName,
      dayIndex,
      hasVideo: videoCta && !detailsCta,
    });
  }

  // 观感兜底：CTA 文案没解析出来时，上面拿到的 hasVideo 全是 false，宁可返回空
  // 让调用方按「页面结构变了」降级，也不要把 147 张无视频卡片当成集锦。
  if (entries.length > 0 && !entries.some((entry) => entry.hasVideo)) {
    const videoCta = CARD_VIDEO_CTA_RE.test(html);
    const detailsCta = CARD_DETAILS_CTA_RE.test(html);
    if (videoCta && !detailsCta) {
      // 只有一种 CTA 且是 Highlights：整页都是集锦（极少见），全部当有视频。
      for (const entry of entries) entry.hasVideo = true;
    }
  }

  return entries;
}

/* ------------------------------------------------------------------ *
 * 队名归一 / 别名
 * ------------------------------------------------------------------ */

/** 拉丁扩展字符在 NFD 里不会分解，先手工折叠。 */
const CHAR_FOLD: Record<string, string> = {
  ø: "o",
  Ø: "O",
  ß: "ss",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  þ: "th",
  Þ: "TH",
  ð: "d",
  Ð: "D",
  ı: "i",
  İ: "I",
};

function foldToAscii(input: string): string {
  let out = "";
  for (const char of input) out += CHAR_FOLD[char] ?? char;
  return out.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** 小写、去音调、`&` → ` and `、标点 → 空格。 */
function normalizeName(input: string): string {
  return foldToAscii(input)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** 俱乐部通用前后缀 token（不参与区分球队）。 */
const CLUB_TOKENS = new Set([
  "fc",
  "cf",
  "sc",
  "afc",
  "if",
  "ac",
  "as",
  "ss",
  "ssc",
  "us",
  "cd",
  "ud",
  "rc",
  "rfc",
  "cfc",
  "sv",
  "sk",
  "bk",
  "fk",
  "kv",
  "ca",
  "ec",
  "bsc",
  "fsv",
  "tsg",
  "vfl",
  "vfb",
  "spvgg",
]);

/** 个别 token 的规范化写法（如 `utd` = `united`）。 */
const TOKEN_REWRITES: Record<string, string> = {
  utd: "united",
};

/**
 * 队名别名（key/value 都是 `normalizeName` 之后的形式）。
 * 覆盖 ≥20 条常见简写 / 城市名 / 语言差异；宁可少匹配也不乱匹配。
 */
const TEAM_ALIASES: Record<string, string> = {
  // 英超
  "man utd": "manchester united",
  "man united": "manchester united",
  "manchester utd": "manchester united",
  "man city": "manchester city",
  spurs: "tottenham hotspur",
  tottenham: "tottenham hotspur",
  wolves: "wolverhampton wanderers",
  wolverhampton: "wolverhampton wanderers",
  brighton: "brighton",
  "brighton and hove albion": "brighton",
  "brighton hove albion": "brighton",
  newcastle: "newcastle united",
  "newcastle utd": "newcastle united",
  "west ham": "west ham united",
  "west ham utd": "west ham united",
  leicester: "leicester city",
  hull: "hull city",
  norwich: "norwich city",
  // 意甲 / 西甲 / 德甲 / 法甲
  inter: "internazionale",
  "inter milan": "internazionale",
  "internazionale milano": "internazionale",
  juve: "juventus",
  milan: "ac milan",
  "as roma": "roma",
  "ss lazio": "lazio",
  "ssc napoli": "napoli",
  barca: "barcelona",
  "fc barcelona": "barcelona",
  atletico: "atletico madrid",
  atleti: "atletico madrid",
  "club atletico de madrid": "atletico madrid",
  betis: "real betis",
  sociedad: "real sociedad",
  athletic: "athletic bilbao",
  "athletic club": "athletic bilbao",
  dortmund: "borussia dortmund",
  bvb: "borussia dortmund",
  bayern: "bayern munich",
  "bayern munchen": "bayern munich",
  "fc bayern munchen": "bayern munich",
  monchengladbach: "borussia monchengladbach",
  leverkusen: "bayer leverkusen",
  leipzig: "rb leipzig",
  frankfurt: "eintracht frankfurt",
  stuttgart: "vfb stuttgart",
  cologne: "koln",
  "1 fc koln": "koln",
  schalke: "schalke 04",
  hertha: "hertha berlin",
  werder: "werder bremen",
  psg: "paris saint germain",
  "paris sg": "paris saint germain",
  "paris st germain": "paris saint germain",
  marseille: "marseille",
  "olympique marseille": "marseille",
  lyon: "lyon",
  "olympique lyonnais": "lyon",
  // 荷甲 / 葡超 / 苏超 / 土超
  psv: "psv eindhoven",
  "ajax amsterdam": "ajax",
  "feyenoord rotterdam": "feyenoord",
  "fc porto": "porto",
  "sl benfica": "benfica",
  sporting: "sporting cp",
  "sporting lisbon": "sporting cp",
  hibs: "hibernian",
  basaksehir: "istanbul basaksehir",
  // 希超 / 比甲 / 俄超 / 北欧
  "paok thessaloniki": "paok",
  "ofi crete": "ofi",
  "lommel sk": "lommel",
  lask: "lask",
  "lask linz": "lask",
  // 低级别英格兰
  "sheffield utd": "sheffield united",
  qpr: "queens park rangers",
  preston: "preston north end",
  cardiff: "cardiff city",
  swansea: "swansea city",
  lincoln: "lincoln city",
  charlton: "charlton athletic",
  derby: "derby county",
  // 美洲 / 亚洲
  pumas: "pumas unam",
  tigres: "tigres uanl",
  "cf america": "america",
  "athletico paranaense": "atletico paranaense",
  "shabab al ahli dubai": "shabab al ahli",
  "northeast united": "north east united",
  "sc delhi": "sporting club delhi",
  "lamontville golden arrows": "golden arrows",
};

/** 去掉数字 token（`Mainz 05` / `1. FC Köln`）和俱乐部通用前后缀。 */
function stripClubTokens(normalized: string): string {
  return normalized
    .split(" ")
    .filter((token) => token.length > 0)
    .map((token) => TOKEN_REWRITES[token] ?? token)
    .filter((token) => !/^\d+$/.test(token) && !CLUB_TOKENS.has(token))
    .join(" ");
}

/** 归一后的「球队标识」：先查完整别名，再剥后缀后查别名。 */
function canonicalTeamName(name: string): string {
  const normalized = normalizeName(name);
  if (!normalized) return "";
  const direct = TEAM_ALIASES[normalized];
  if (direct) return direct;
  const stripped = stripClubTokens(normalized);
  if (!stripped) return "";
  return TEAM_ALIASES[stripped] ?? stripped;
}

/** 青年队 / 女足 / 预备队：hoofoot 只镜像一线队，直接放弃匹配（防止 U19 错配）。 */
const YOUTH_MARKER_RE =
  /(?:^|[\s(])u-?1[5-9]\b|u-?2[0-3]\b|\byouth\b|\bwomen\b|\(w\)|\bladies\b|\breserves?\b/i;

function isYouthOrReserve(name: string | null | undefined): boolean {
  return typeof name === "string" && YOUTH_MARKER_RE.test(name);
}

/** 单侧队名匹配等级：3 = 归一后完全一致，2 = 别名归一同值，0 = 不匹配。 */
function nameTier(queryName: string, entryName: string): number {
  const queryNormalized = normalizeName(queryName);
  const entryNormalized = normalizeName(entryName);
  if (!queryNormalized || !entryNormalized) return 0;
  if (queryNormalized === entryNormalized) return TIER_EXACT;
  const queryCanonical = canonicalTeamName(queryName);
  const entryCanonical = canonicalTeamName(entryName);
  if (!queryCanonical || !entryCanonical) return 0;
  return queryCanonical === entryCanonical ? TIER_ALIAS : 0;
}

/** 联赛名只做同分时的加分项，永远不能把低分候选「救」成匹配。 */
function leagueHintBonus(
  queryLeague: string | null | undefined,
  entryLeague: string | null,
): number {
  if (!queryLeague || !entryLeague) return 0;
  const queryCompact = normalizeName(queryLeague).replace(/ /g, "");
  const entryCompact = normalizeName(entryLeague).replace(/ /g, "");
  if (!queryCompact || !entryCompact) return 0;
  if (queryCompact === entryCompact) return 1;
  if (
    queryCompact.includes(entryCompact) ||
    entryCompact.includes(queryCompact)
  ) {
    return 1;
  }
  const queryTokens = normalizeName(queryLeague).split(" ");
  const entryTokens = new Set(normalizeName(entryLeague).split(" "));
  const shared = queryTokens.filter(
    (token) => token.length >= 4 && entryTokens.has(token),
  );
  return shared.length > 0 ? 1 : 0;
}

/* ------------------------------------------------------------------ *
 * 日期 / 时间
 * ------------------------------------------------------------------ */

/** 开球时间（ISO 或 `YYYY-MM-DD HH:mm:ss`）→ UTC 天序号；解析不了返回 null。 */
function parseQueryDay(utcTime: string | null | undefined): number | null {
  const ms = parseQueryTimeMs(utcTime);
  if (ms == null) return null;
  return Math.floor(ms / DAY_MS);
}

/**
 * 开球时间 → UTC 毫秒时间戳；解析不了返回 null。
 *
 * 支持两种格式：ISO（`2026-11-24T20:00:00.000Z`，fotmob 的 `status.utcTime`）
 * 和 `YYYY-MM-DD HH:mm:ss`（无时区时按 UTC 处理，避免宿主时区影响 TTL/匹配结果）。
 */
function parseQueryTimeMs(utcTime: string | null | undefined): number | null {
  if (typeof utcTime !== "string") return null;
  const text = utcTime.trim();
  if (!text) return null;

  const dateTime =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(
      text,
    );
  if (dateTime) {
    const zone = dateTime[8];
    if (zone) {
      const parsed = Date.parse(text.replace(" ", "T"));
      if (Number.isFinite(parsed)) return parsed;
    }
    const fraction = dateTime[7]
      ? Math.round(Number(`0.${dateTime[7]}`) * 1000)
      : 0;
    return Date.UTC(
      Number(dateTime[1]),
      Number(dateTime[2]) - 1,
      Number(dateTime[3]),
      Number(dateTime[4]),
      Number(dateTime[5]),
      dateTime[6] ? Number(dateTime[6]) : 0,
      fraction,
    );
  }

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) {
    return Date.UTC(
      Number(dateOnly[1]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[3]),
    );
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/* ------------------------------------------------------------------ *
 * 匹配
 * ------------------------------------------------------------------ */

/** 在列表卡片里找唯一最可信的一场；找不到 / 有并列最高分都返回 null。 */
function findMatch(
  query: HighlightQuery,
  entries: HoofootEntry[],
): HoofootEntry | null {
  const queryDay = parseQueryDay(query.utcTime);
  const candidates: MatchCandidate[] = [];

  for (const entry of entries) {
    // 只匹配有视频的已完赛卡片；View Details 的场次没有集锦可看。
    if (!entry.hasVideo) continue;
    const homeTier = nameTier(query.homeName, entry.homeName);
    const awayTier = nameTier(query.awayName, entry.awayName);
    if (!homeTier || !awayTier) continue;

    let dateBonus = 0;
    if (queryDay != null) {
      const delta = Math.abs(entry.dayIndex - queryDay);
      if (delta > 1) continue; // 时区容错 ±1 天，超出就当作不同场次
      dateBonus = delta === 0 ? DATE_SAME_DAY : DATE_NEAR_DAY;
    }

    const baseScore = homeTier + awayTier + dateBonus;
    if (baseScore < MIN_MATCH_SCORE) continue;
    candidates.push({
      entry,
      score: baseScore + leagueHintBonus(query.leagueName, entry.leagueName),
    });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 1 && candidates[0].score === candidates[1].score) {
    // 并列最高分说明无法确定是哪一场（例如同一天同队名的杯赛/联赛两回合），放弃。
    return null;
  }
  return candidates[0].entry;
}

function toHighlightResult(entry: HoofootEntry): HighlightResult {
  return {
    matched: true,
    title: `${entry.homeName} vs ${entry.awayName} 集锦`,
    // 播放器 `hoofoot.thertstv.com` 返回 x-frame-options: SAMEORIGIN，跨域 iframe
    // 必定被浏览器拦截，所以这里不返回 embedUrl，只用 pageUrl 做外链跳转。
    pageUrl: entry.pageUrl,
    thumbnailUrl: entry.thumbnailUrl,
    source: "hoofoot",
  };
}

/* ------------------------------------------------------------------ *
 * SQLite 缓存
 * ------------------------------------------------------------------ */

/**
 * 负缓存 TTL（Round 43）：按「是否在集锦主动轮询窗口内」分档。
 *  - 开球时间解析不了 → 6 小时（原行为，保守）；
 *  - 开球后 26 小时（近似结束 2h + 轮询窗口 24h）内 → 1 小时，让下一轮 cron
 *    主动重查；用户这期间访问也最多每小时触发一次刷新；
 *  - 窗口结束 → 6 小时，停主动轮询、恢复被动模式（等用户访问触发重查）。
 * 纯函数（`now` 由调用方传入），与 `selectHighlightPollCandidates()` 共用同一
 * 时间公式，两边不会出现窗口判定不一致。
 */
export function negativeTtlMs(kickoffMs: number | null, now: number): number {
  if (kickoffMs == null || !Number.isFinite(kickoffMs)) return TTL_NEGATIVE_MS;
  const endedAt = kickoffMs + MATCH_END_APPROX_MS;
  // 下界：还没到近似结束时刻（赛前/赛中）仍按 6h，不进入 1h 轮询档位。
  if (now < endedAt) return TTL_NEGATIVE_MS;
  return now - endedAt <= HIGHLIGHT_POLL_WINDOW_MS
    ? TTL_NEGATIVE_RECENT_MS
    : TTL_NEGATIVE_MS;
}

/** 结果缓存 TTL：正缓存按比赛结束时间分档，负缓存按轮询窗口分档（见上）。 */
function cacheTtlMs(query: HighlightQuery, matched: boolean): number {
  if (!matched) {
    return negativeTtlMs(parseQueryTimeMs(query.utcTime), Date.now());
  }
  const kickoffMs = parseQueryTimeMs(query.utcTime);
  if (kickoffMs == null) return TTL_ARCHIVE_MS;
  // 用开球时间近似结束时间（比真实结束时间早约 2 小时，偏保守）。
  return Date.now() - kickoffMs <= DAY_MS ? TTL_RECENT_MS : TTL_ARCHIVE_MS;
}

function isHighlightResult(value: unknown): value is HighlightResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.matched !== "boolean") return false;
  if (record.source !== "hoofoot") return false;
  if (!record.matched) return true;
  return typeof record.pageUrl === "string" && record.pageUrl.length > 0;
}

/**
 * 从 `match_highlights` + `matches` 派生的候选行里，挑出本轮该主动重查的比赛
 * （Round 43，纯函数，方便单测；保持输入顺序）。
 *
 * 入选条件（全部满足）：
 *  - payload 是合法 `HighlightResult` 且 `matched === false`（正缓存立即停止轮询）；
 *  - 主客队名齐全（与 `normalizeLookupQuery` 的口径一致，缺名也匹配不出集锦）；
 *  - 开球时间可解析，`now` 已过「开球 + 2h 近似结束」，且距离近似结束 ≤24h；
 *  - 距上次查询 hoofoot ≥1h（`fetched_at` 在缓存写入时维护，重启后从 DB 恢复）。
 */
export function selectHighlightPollCandidates(
  rows: readonly HighlightPollRow[],
  now: number,
): HighlightPollRow[] {
  const picked: HighlightPollRow[] = [];
  for (const row of rows) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.payload);
    } catch {
      continue;
    }
    if (!isHighlightResult(parsed) || parsed.matched) continue;

    const homeName = typeof row.homeName === "string" ? row.homeName.trim() : "";
    const awayName = typeof row.awayName === "string" ? row.awayName.trim() : "";
    if (!homeName || !awayName) continue;

    const kickoffMs = parseQueryTimeMs(row.utcTime);
    if (kickoffMs == null) continue;
    const endedAt = kickoffMs + MATCH_END_APPROX_MS;
    if (now < endedAt) continue;
    if (now - endedAt > HIGHLIGHT_POLL_WINDOW_MS) continue;
    if (now - row.fetchedAt < HIGHLIGHT_POLL_INTERVAL_MS) continue;

    picked.push(row);
  }
  return picked;
}

/**
 * 读 SQLite 里该场比赛的原始结果（不判断 TTL）；DB 异常 / 损坏 payload → null。
 * `fetchedAt` 是写入时间，调用方用它算缓存年龄。
 */
function readCachedEntry(
  matchId: string,
): { result: HighlightResult; fetchedAt: number } | null {
  try {
    const row = getMatchHighlightRow(matchId);
    if (!row) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.payload);
    } catch {
      return null;
    }
    if (!isHighlightResult(parsed)) return null;
    return { result: parsed, fetchedAt: row.fetchedAt };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[hoofoot] cache read failed: ${reason}`);
    return null;
  }
}

/**
 * 缓存状态：
 *  - `fresh`：TTL 内 → 直接渲染，不需要后台刷新；
 *  - `stale`：有集锦但已过 TTL → 先渲染旧值（封面/链接不会烂），同时后台刷新；
 *  - `null`：无缓存 / 负缓存过期 / 年龄非法 → 当未命中处理。
 */
function cacheStatus(
  query: HighlightQuery,
  result: HighlightResult,
  age: number,
): "fresh" | "stale" | null {
  if (!Number.isFinite(age) || age < 0) return null;
  if (age <= cacheTtlMs(query, result.matched)) return "fresh";
  // 负缓存过期就重新给一次机会；正缓存（有集锦）在兜底窗口内继续展示。
  if (!result.matched) return null;
  return age <= TTL_ARCHIVE_MS ? "stale" : null;
}

/** 写内存结果缓存（超容量 FIFO 淘汰最旧一条；内存只做加速，丢了可回源 SQLite）。 */
function rememberResult(matchId: string, result: HighlightResult, at: number): void {
  if (resultMemory.size >= RESULT_MEMORY_MAX) {
    const oldest = resultMemory.keys().next();
    if (!oldest.done) resultMemory.delete(oldest.value);
  }
  resultMemory.set(matchId, { at, result });
}

/** 读缓存（严格 TTL）；DB 异常 / 损坏 payload / TTL 过期都当未命中。 */
function readCachedResult(
  matchId: string,
  query: HighlightQuery,
): HighlightResult | null {
  const entry = readCachedEntry(matchId);
  if (!entry) return null;
  const age = Date.now() - entry.fetchedAt;
  return cacheStatus(query, entry.result, age) === "fresh" ? entry.result : null;
}

/** 写缓存（SQLite + 内存）；DB 异常静默（集锦功能降级，不影响页面）。 */
function writeCachedResult(matchId: string, result: HighlightResult): void {
  try {
    const now = Date.now();
    upsertMatchHighlightRow({
      matchId,
      payload: JSON.stringify(result),
      fetchedAt: now,
      updatedAt: now,
    });
    rememberResult(matchId, result, now);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[hoofoot] cache write failed: ${reason}`);
  }
}

/* ------------------------------------------------------------------ *
 * 对外入口
 * ------------------------------------------------------------------ */

/** `lookupHighlightsCache()` 的结果；比赛详情页只按它分支渲染，绝不打外网。 */
export type CachedHighlightLookup =
  | { status: "fresh"; result: HighlightResult }
  | { status: "stale"; result: HighlightResult }
  | { status: "miss" }
  | { status: "skipped" };

/**
 * 校验并归一化查询：只接受「已完赛 + 主客队名齐全 + 非青年/女足/预备队」的
 * 比赛。返回 null 表示既不该读缓存、也不该触发后台刷新。
 */
function normalizeLookupQuery(
  query: HighlightQuery,
): { matchId: string; query: HighlightQuery } | null {
  if (!query || query.finished !== true) return null;

  const matchId = String(query.matchId ?? "").trim();
  const homeName =
    typeof query.homeName === "string" ? query.homeName.trim() : "";
  const awayName =
    typeof query.awayName === "string" ? query.awayName.trim() : "";
  if (!matchId || !homeName || !awayName) return null;

  // 青年队 / 女足 / 预备队的比赛 hoofoot 不镜像，别用一线队视频错配。
  if (
    isYouthOrReserve(homeName) ||
    isYouthOrReserve(awayName) ||
    isYouthOrReserve(query.leagueName)
  ) {
    return null;
  }

  return { matchId, query: { ...query, homeName, awayName } };
}

/**
 * **同步只读**：内存 → SQLite，毫秒级返回，绝不打外网。
 *
 * 比赛详情页（ISR/RSC 首字节路径）只用这个函数：
 *  - `fresh` → 直接渲染（集锦卡片照常 SSR）；
 *  - `stale` → 先渲染旧值，由调用方触发后台刷新；
 *  - `miss` → 调用方触发后台刷新，本次降级为「暂无集锦」；
 *  - `skipped` → 未开赛 / 队名不全 / 青年队等，不渲染也不刷新。
 */
export function lookupHighlightsCache(
  query: HighlightQuery,
): CachedHighlightLookup {
  const normalized = normalizeLookupQuery(query);
  if (!normalized) return { status: "skipped" };

  const { matchId } = normalized;
  try {
    const memory = resultMemory.get(matchId);
    if (memory) {
      const status = cacheStatus(
        normalized.query,
        memory.result,
        Date.now() - memory.at,
      );
      if (status) return { status, result: memory.result };
      resultMemory.delete(matchId);
    }

    const entry = readCachedEntry(matchId);
    if (!entry) return { status: "miss" };

    const status = cacheStatus(
      normalized.query,
      entry.result,
      Date.now() - entry.fetchedAt,
    );
    if (!status) return { status: "miss" };

    // 回填内存（SQLite 的 fetchedAt 才是真实写入时间，别用 now 续命）。
    rememberResult(matchId, entry.result, entry.fetchedAt);
    return { status, result: entry.result };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[hoofoot] cache lookup failed: ${reason}`);
    return { status: "miss" };
  }
}

/**
 * **后台刷新**：抓列表 → 匹配 → 写回 SQLite + 内存。永不 throw。
 *
 * 只能在 Next `after()` / fire-and-forget 里调用，渲染路径绝不 await 它。
 * 同一场比赛单飞（`refreshInflight`）；全局 ≥20s 外网间隔与 6s 超时由
 * `getListEntries()` / `fetchListEntries()` 保证。列表新鲜时顺手写负缓存，
 * 避免没有集锦的比赛每次打开都重新抓。
 */
export async function refreshMatchHighlights(
  query: HighlightQuery,
): Promise<void> {
  const normalized = normalizeLookupQuery(query);
  if (!normalized) return;

  const { matchId } = normalized;
  const running = refreshInflight.get(matchId);
  if (running) return running;

  const task = (async (): Promise<void> => {
    try {
      const list = await getListEntries();
      if (!list) return;
      const entry = findMatch(normalized.query, list.entries);
      const result = entry ? toHighlightResult(entry) : NO_HIGHLIGHT;
      if (entry || list.fresh) writeCachedResult(matchId, result);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(`[hoofoot] background refresh failed: ${reason}`);
    }
  })().finally(() => {
    refreshInflight.delete(matchId);
  });

  refreshInflight.set(matchId, task);
  return task;
}

/* ------------------------------------------------------------------ *
 * 负缓存主动轮询（Round 43）
 * ------------------------------------------------------------------ */

/** `pollPendingHighlights()` 的返回统计（prefetch 路由原样写进 JSON 供验证）。 */
export interface HighlightPollStats {
  /** 本轮从 DB 粗筛出的候选行数（已按 fetched_at 升序、受 limit 限制） */
  scanned: number;
  /** 实际调用 `refreshMatchHighlights()` 的场次数 */
  polled: number;
  /** 本轮重查后 `matched:true` 的场次数（于是下一轮不再入选） */
  matchedNow: number;
  /** 本轮总耗时（ms，含预算截断后的收尾） */
  elapsedMs: number;
}

/**
 * 主动轮询「比赛结束后 24 小时内仍是负缓存」的集锦（Round 43）。
 *
 * 由现有 `app/api/news/prefetch` 的每 20 分钟 crontab 在新闻预热之后调用：
 *  - 候选每轮从 `match_highlights` + `matches` 现算，**不新增表、不依赖进程内存**
 *    （服务器重启后下一轮 cron 自动恢复，不会丢 / 不会重复轮询）；
 *  - 复用 `refreshMatchHighlights()` 的完整查询 + 写缓存路径：列表 7 分钟缓存、
 *    全局 ≥20s 外网间隔、单飞、负缓存 TTL 全部原样不变；
 *  - 顺序串行（不并发）执行，`budgetMs` 到点即停，避免拖垮 cron；
 *  - DB / 网络异常全部吞掉，**永不 throw**，只返回已有统计。
 */
export async function pollPendingHighlights(opts?: {
  budgetMs?: number;
  limit?: number;
}): Promise<HighlightPollStats> {
  const started = Date.now();
  const now = started;
  const budgetMs = opts?.budgetMs ?? 8_000;
  const limit = opts?.limit ?? 40;
  let rows: HighlightPollRow[] = [];
  let polled = 0;
  let matchedNow = 0;

  try {
    // SQL 只做粗筛（26h 内开球的终态比赛），精确窗口 / 1h 间隔由纯函数判断。
    const floor = new Date(
      now - HIGHLIGHT_POLL_WINDOW_MS - MATCH_END_APPROX_MS,
    ).toISOString();
    rows = listHighlightPollRows(floor, limit);
    const candidates = selectHighlightPollCandidates(rows, now);

    for (const row of candidates) {
      if (Date.now() - started > budgetMs) break;

      const query: HighlightQuery = {
        matchId: row.matchId,
        homeName: row.homeName ?? "",
        awayName: row.awayName ?? "",
        utcTime: row.utcTime,
        finished: true,
        leagueName: row.leagueName,
      };
      await refreshMatchHighlights(query);
      polled += 1;

      // 用刚写回的缓存判断结果（refreshMatchHighlights 内部可能命中列表缓存，
      // 不一定真发外网请求，这里以最终落库 / 内存值为准）。
      const entry = readCachedEntry(row.matchId);
      const matched = entry?.result.matched === true;
      if (matched) matchedNow += 1;
      const fetchedAgeMs = entry ? Date.now() - entry.fetchedAt : null;
      console.info(
        `[hoofoot-poll] match=${row.matchId} matched=${matched} fetchedAgeMs=${fetchedAgeMs ?? "n/a"} elapsedMs=${Date.now() - started}`,
      );
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[hoofoot-poll] failed: ${reason}`);
  }

  return {
    scanned: rows.length,
    polled,
    matchedNow,
    elapsedMs: Date.now() - started,
  };
}

/**
 * 查询一场比赛的 Hoofoot 高光集锦（**可能 await 外网**，仅供服务端 API 路由
 * `/api/highlights` 这类可以同步等结果的调用方使用；比赛详情页请用
 * `lookupHighlightsCache()` + `refreshMatchHighlights()`）。
 *
 * 规则：
 *  - `finished !== true` 直接返回 `NO_HIGHLIGHT`，不发任何外网请求；
 *  - 只匹配列表页 CTA 为 `Highlights`（真有视频）的已完赛卡片；
 *  - 主客队两侧都要命中（精确 / 别名归一），日期容错 ±1 天；
 *  - 命中多条且最高分并列 → 视为无法确定，返回 `NO_HIGHLIGHT`；
 *  - 任何异常（超时 / 网络 / 解析 / DB）都静默返回 `NO_HIGHLIGHT`，绝不 throw。
 */
export async function getMatchHighlights(
  query: HighlightQuery,
): Promise<HighlightResult> {
  try {
    const normalized = normalizeLookupQuery(query);
    if (!normalized) return NO_HIGHLIGHT;

    const { matchId } = normalized;
    const cached = readCachedResult(matchId, normalized.query);
    if (cached) return cached;

    const list = await getListEntries();
    if (!list) return NO_HIGHLIGHT;

    const entry = findMatch(normalized.query, list.entries);
    const result = entry ? toHighlightResult(entry) : NO_HIGHLIGHT;

    // 只有拿到本轮新鲜列表时，才写「没有集锦」的负缓存（页面结构变了/网络失败
    // 时不写，避免把暂时性问题缓存 6 小时）。
    if (entry || list.fresh) {
      writeCachedResult(matchId, result);
    }
    return result;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[hoofoot] unexpected failure: ${reason}`);
    return NO_HIGHLIGHT;
  }
}
