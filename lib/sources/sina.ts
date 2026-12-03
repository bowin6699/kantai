/**
 * 新浪体育中文足球资讯源适配器。
 *
 * 为什么抓 HTML：新浪体育的栏目页资讯列表是客户端渲染的（`#feed-content` 是空壳，
 * 数据由运行时 JS 拉接口填充），页面里也没有暴露出可用的列表接口。但每个栏目页
 * 尾部有一份给搜索引擎的隐藏列表（`<div style="display:none!important">` 里的
 * `<li><a href="…doc-xxxx.shtml">标题</a></li>`），条目按时间倒序、数量足够，
 * 正好可以直接解析，不需要额外的接口逆向。
 *
 * 两条硬约束：
 *  1. 必须带浏览器 UA。新浪对默认 UA 的抓取时好时坏，生产机在阿里云，实测
 *     带 UA 可稳定拿到 200。
 *  2. 失败只能返回空数组。新闻区块是锦上添花，绝不能因为外站挂掉把 /news 拖崩。
 */

export interface SinaNewsItem {
  id: string;
  title: string;
  url: string;
  source: "新浪体育";
  /** 取 URL 路径里的日期，形如 `2026-11-18`；取不到为 null。 */
  publishedAt: string | null;
  image?: string | null;
  channel: "国际" | "国内";
}

/** 新浪页面只认这个 UA（服务器实测结论，别换成 fetch 默认 UA）。 */
export const SINA_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const FEEDS: ReadonlyArray<{ url: string; channel: SinaNewsItem["channel"] }> = [
  { url: "https://sports.sina.com.cn/global/", channel: "国际" },
  { url: "https://sports.sina.com.cn/china/", channel: "国内" },
];

const FETCH_TIMEOUT_MS = 8_000;
const CACHE_TTL_MS = 10 * 60 * 1_000;
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 48;
const MIN_TITLE_CHARS = 6;
const MAX_TITLE_CHARS = 80;

/** 只认文章页链接：sports.sina.com.cn/<频道>/<日期>/doc-xxxx.shtml */
const ARTICLE_HREF_RE =
  /^https?:\/\/sports\.sina\.com\.cn\/[^"'\s]*\/doc-[a-z0-9]+\.shtml$/i;
const ANCHOR_RE = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
const DOC_ID_RE = /doc-([a-z0-9]+)\.shtml/i;
const DATE_IN_URL_RE = /(\d{4}-\d{2}-\d{2})/;
const CJK_RE = /[\u3400-\u9fff]/;
/** 列表页里正常没有图；若页面变体带了 `images` 字段或紧邻 <img>，兜底用第一张。 */
const IMAGES_FIELD_RE =
  /"images"\s*:\s*\[[\s\S]{0,600}?(https?:\/\/n\.sinaimg\.cn\/[^"'\s\\<>]+)/i;
const IMG_SRC_RE = /https?:\/\/n\.sinaimg\.cn\/[^"'\s\\<>]+?\.(?:jpe?g|png|webp)/i;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  middot: "·",
};

type CacheEntry = { at: number; items: SinaNewsItem[] };

let cache: CacheEntry | null = null;
let inflight: Promise<SinaNewsItem[]> | null = null;

/* ------------------------------- 文本工具 ------------------------------- */

function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z][a-z0-9]+);/gi, (whole, name: string) => {
      const named = NAMED_ENTITIES[name.toLowerCase()];
      return named ?? whole;
    });
}

function fromCodePoint(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 0x10ffff) return "";
  try {
    return String.fromCodePoint(value);
  } catch {
    return "";
  }
}

/** 去掉注释/标签/脚本，解 HTML 实体，压缩空白。 */
function plainText(fragment: string): string {
  const stripped = fragment
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  return decodeEntities(stripped).replace(/\s+/g, " ").trim();
}

/* ------------------------------- 解析工具 ------------------------------- */

function dateFromUrl(url: string): string | null {
  try {
    const path = new URL(url).pathname;
    const match = DATE_IN_URL_RE.exec(path) ?? DATE_IN_URL_RE.exec(url);
    return match ? match[1] : null;
  } catch {
    const match = DATE_IN_URL_RE.exec(url);
    return match ? match[1] : null;
  }
}

/**
 * 频道以 URL 路径为准：global 栏目页里也会链到国内频道的文章，
 * 单看「来自哪个栏目页」会标错。
 */
function channelFor(url: string, fallback: SinaNewsItem["channel"]): SinaNewsItem["channel"] {
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    return fallback;
  }
  if (/^\/china\//.test(path)) return "国内";
  if (/^\/(?:g|global|e|world)\//.test(path)) return "国际";
  return fallback;
}

/** 列表一般没图；有的话取 title 所在 <li> 内的图，避免把页头图标配错。 */
function imageNear(html: string, anchorIndex: number): string | null {
  const liStart = html.lastIndexOf("<li", anchorIndex);
  const liEnd = html.indexOf("</li>", anchorIndex);
  const scoped =
    liStart >= 0 && liEnd > anchorIndex && liEnd - liStart <= 6_000
      ? html.slice(liStart, liEnd)
      : html.slice(Math.max(0, anchorIndex - 600), Math.min(html.length, anchorIndex + 1_000));

  const fromField = IMAGES_FIELD_RE.exec(scoped);
  if (fromField) return fromField[1];
  const fromImg = IMG_SRC_RE.exec(scoped);
  return fromImg ? fromImg[0] : null;
}

/** 从一页 HTML 里切出文章条目。 */
function parseItems(html: string, pageChannel: SinaNewsItem["channel"]): SinaNewsItem[] {
  const items: SinaNewsItem[] = [];
  const seen = new Set<string>();

  ANCHOR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ANCHOR_RE.exec(html)) !== null) {
    const href = decodeEntities(match[1]).trim();
    if (!ARTICLE_HREF_RE.test(href)) continue;

    const title = plainText(match[2]);
    if (title.length < MIN_TITLE_CHARS || title.length > MAX_TITLE_CHARS) continue;
    if (!CJK_RE.test(title)) continue;
    if (seen.has(href)) continue;
    seen.add(href);

    const docId = DOC_ID_RE.exec(href);
    items.push({
      id: docId ? `sina-${docId[1]}` : href,
      title,
      url: href,
      source: "新浪体育",
      publishedAt: dateFromUrl(href),
      image: imageNear(html, match.index),
      channel: channelFor(href, pageChannel),
    });
  }

  return items;
}

/** 去重（按 url）、日期倒序（同日保留页面原顺序）、最多 MAX_LIMIT 条。 */
function mergeItems(lists: SinaNewsItem[][]): SinaNewsItem[] {
  const seen = new Set<string>();
  const merged: SinaNewsItem[] = [];

  for (const list of lists) {
    for (const item of list) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      merged.push(item);
    }
  }

  merged.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
  return merged.slice(0, MAX_LIMIT);
}

/* ------------------------------- 抓取 ------------------------------- */

async function fetchFeed(feed: (typeof FEEDS)[number]): Promise<SinaNewsItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(feed.url, {
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "User-Agent": SINA_UA,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
    });

    if (!res.ok) {
      console.warn(`[sina] ${feed.channel}栏目抓取失败：HTTP ${res.status} ${feed.url}`);
      return [];
    }

    return parseItems(await res.text(), feed.channel);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[sina] ${feed.channel}栏目抓取失败：${message} ${feed.url}`);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function load(): Promise<SinaNewsItem[]> {
  const lists = await Promise.all(FEEDS.map((feed) => fetchFeed(feed)));
  const items = mergeItems(lists);

  if (items.length === 0) {
    console.warn("[sina] 两个栏目页都没有解析到资讯，本次返回空列表");
    return [];
  }

  cache = { at: Date.now(), items };
  return items;
}

/**
 * 拉取新浪体育中文足球资讯。失败返回空数组，绝不抛错。
 * 同一进程内缓存 10 分钟，并发请求共用一次抓取。
 */
export async function fetchSinaNews(limit = DEFAULT_LIMIT): Promise<SinaNewsItem[]> {
  const size = Number.isFinite(limit)
    ? Math.min(Math.max(Math.trunc(limit), 1), MAX_LIMIT)
    : DEFAULT_LIMIT;

  if (cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return cache.items.slice(0, size);
  }

  if (!inflight) {
    inflight = load().finally(() => {
      inflight = null;
    });
  }

  return (await inflight).slice(0, size);
}
