/**
 * 站内新闻正文：URL → 缓存 key、HTML → 段落、远程抓取。
 *
 * Server-only：`node:crypto` + 抓取外部页面，只能从服务端组件/路由引用。
 * 不引入任何 npm 依赖，解析全部用正则完成（新闻页结构简单，正则足够且
 * 不会被任意 HTML 的 DOM 解析成本拖垮）。
 *
 * 抓取策略
 *  - 只允许 http(s)，拒绝 localhost / 私网 / 链路本地 / CGNAT / IPv6 本地地址，
 *    重定向逐跳复检，避免把本机服务当成新闻源（SSRF）。
 *  - 浏览器 UA + 12 s 总超时；只接受 text/html；最多读 2 MB。
 *  - 失败一律返回 null，由页面渲染「去原文阅读」，绝不把异常抛给用户。
 */

import "server-only";

import { createHash } from "node:crypto";

import generated from "./zhNames.generated.json";
import { TEAM } from "./zhNames";

export interface ExtractedArticle {
  title: string | null;
  paragraphs: string[];
  /** 封面图（og:image / twitter:image 优先，正文第一张有效配图兜底）。 */
  image?: string | null;
  /** 正文内额外配图（最多 3 张，已去重、不含封面）。 */
  images?: string[];
}

/** 正文最多保留的段落数。 */
const MAX_PARAGRAPHS = 60;
/** 短于此长度的 `<p>` 多半是导航/署名/图注，丢弃。 */
const MIN_PARAGRAPH_CHARS = 60;
/** 单段长度上限：防止把内联 JSON/脚本误当正文。 */
const MAX_PARAGRAPH_CHARS = 4_000;
/**
 * 文章配图上限：封面之外的正文配图最多保留 3 张（页面只用前 2 张，
 * 多留一张给以后做图集）。
 */
const MAX_IMAGES = 3;
/** `<img>` 宽/高小于该值按图标/头像处理，不当作配图。 */
const MIN_IMAGE_SIDE = 200;
/** 响应正文读取上限。 */
const MAX_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 4;

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** 缓存主键：同一 URL（含 query）永远映射到同一行。 */
export function newsKey(url: string): string {
  return createHash("sha1").update(url.trim()).digest("hex");
}

/* ------------------------------------------------------------------ *
 * 实体解码
 * ------------------------------------------------------------------ */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  deg: "°",
  middot: "·",
  bull: "•",
  laquo: "«",
  raquo: "»",
  eacute: "é",
  egrave: "è",
  aacute: "á",
  agrave: "à",
  oacute: "ó",
  uuml: "ü",
  ouml: "ö",
  auml: "ä",
  szlig: "ß",
};

function fromCodePoint(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

/**
 * 常见 HTML 实体解码。命名实体只过一遍，避免 `&amp;quot;` 被二次解码成 `"`。
 */
function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z][a-z0-9]+);/gi, (whole, name: string) => {
      const value = NAMED_ENTITIES[name.toLowerCase()];
      return value === undefined ? whole : value;
    });
}

/** 标签 → 纯文本：去注释/脚本/样式，剥标签，解码实体，压空白。 */
function cleanText(fragment: string): string {
  const stripped = fragment
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  return decodeEntities(stripped).replace(/\s+/g, " ").trim();
}

/* ------------------------------------------------------------------ *
 * 解析
 * ------------------------------------------------------------------ */

/** 平台引导语（“下载 App 观看”“请使用 Chrome 浏览器”）不是正文，直接丢弃。 */
const PROMO_PARAGRAPH =
  /(请使用.{0,10}浏览器|通过.{0,30}(App|app|应用|网站|官网).{0,20}(关注|观看|收听)|(点击|下载|扫码).{0,20}(App|app|应用|订阅)|订阅.{0,10}(频道|推送)|download the .{0,20}app|follow .{0,40}via the .{0,20}(app|website)|watch (on|via) .{0,20}(app|website)|click here to subscribe|free newsletter|sign up .{0,20}newsletter|read the latest .{0,60}(news|analysis|insight)|from si fc|(根据|来自).{0,20}SI FC)/i;

export function isPromoParagraph(text: string): boolean {
  return PROMO_PARAGRAPH.test(text);
}

export function stripPromoParagraphs(paragraphs: string[]): string[] {
  return paragraphs.filter((p) => p.trim().length > 0 && !isPromoParagraph(p));
}

/** `<p>` → 合格段落（长度过滤、连续重复去重、最多 60 段）。 */
function paragraphsFrom(scope: string): string[] {
  const out: string[] = [];
  let previous = "";
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi;
  let match: RegExpExecArray | null;

  while ((match = pRe.exec(scope)) !== null && out.length < MAX_PARAGRAPHS) {
    const text = cleanText(match[1]);
    if (text.length < MIN_PARAGRAPH_CHARS || text.length > MAX_PARAGRAPH_CHARS) continue;
    if (text === previous) continue;
    if (isPromoParagraph(text)) continue;
    previous = text;
    out.push(text);
  }

  return out;
}

function titleFrom(html: string): string | null {
  const patterns = [
    /<meta\b[^>]*\bproperty\s*=\s*["']og:title["'][^>]*\bcontent\s*=\s*["']([^"']*)["'][^>]*>/i,
    /<meta\b[^>]*\bcontent\s*=\s*["']([^"']*)["'][^>]*\bproperty\s*=\s*["']og:title["'][^>]*>/i,
    /<meta\b[^>]*\bname\s*=\s*["']twitter:title["'][^>]*\bcontent\s*=\s*["']([^"']*)["'][^>]*>/i,
    /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i,
    /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (!match) continue;
    const title = cleanText(match[1]);
    if (title) return title.slice(0, 300);
  }
  return null;
}

/** 去掉脚本/样式，避免内联 JSON 里的 `<\/p>` 被当成正文。 */
function withoutScripts(html: string): string {
  return html.replace(
    /<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    " ",
  );
}

/* ------------------------------------------------------------------ *
 * 配图
 * ------------------------------------------------------------------ */

/**
 * 图片 URL 噪点：logo/图标/头像/二维码/统计像素/分享按钮。
 * og:image 和正文 `<img>` 都过这一层，避免把网站 chrome 当配图。
 */
const IMAGE_NOISE_RE =
  /(\.svg(?:[?#]|$)|logo|icon|favicon|sprite|avatar|emoji|badge|qrcode|qr[-_]?code|placeholder|spacer|blank\.(?:gif|png|jpe?g)|pixel\.(?:gif|png)|1x1|transparent|share[-_](?:icon|button)|weibo|wechat|subscribe|newsletter|app[-_]?(?:icon|badge|download))/i;

/** `property="og:image"` / `name="twitter:image"`，两种属性顺序都认。 */
const META_IMAGE_PATTERNS: RegExp[] = [
  /<meta\b[^>]*\bproperty\s*=\s*["']og:image(?::url|:secure_url)?["'][^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*>/i,
  /<meta\b[^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*\bproperty\s*=\s*["']og:image(?::url|:secure_url)?["'][^>]*>/i,
  /<meta\b[^>]*\bname\s*=\s*["']twitter:image(?::src)?["'][^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*>/i,
  /<meta\b[^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*\bname\s*=\s*["']twitter:image(?::src)?["'][^>]*>/i,
];

function attrValue(tag: string, name: string): string | null {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(tag);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

/**
 * 图片地址规整：解码实体、允许相对地址（用文章 URL 当 base）、只留 http(s)，
 * 再按 URL 关键词过滤噪点。不合格返回 null。
 */
function imageUrlFrom(raw: string | null, baseUrl?: string): string | null {
  if (!raw) return null;
  const src = decodeEntities(raw).trim();
  if (src.length < 12) return null;
  if (/^(data|blob|javascript|mailto|about|file):/i.test(src)) return null;

  let parsed: URL;
  try {
    parsed = new URL(src, baseUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;

  const href = parsed.toString();
  if (IMAGE_NOISE_RE.test(href)) return null;
  return href;
}

/**
 * 从一段 HTML 里挑正文配图：`<img>` 按顺序取，过滤 data:、1x1、
 * 宽高 < 200 的图标以及 logo/二维码等 URL 关键词。
 */
function imagesFrom(scope: string, baseUrl?: string): string[] {
  const out: string[] = [];
  const push = (raw: string | null) => {
    const url = imageUrlFrom(raw, baseUrl);
    if (url && !out.includes(url)) out.push(url);
  };

  const imgRe = /<img\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = imgRe.exec(scope)) !== null) {
    if (out.length >= MAX_IMAGES + 1) break;
    const tag = match[0];
    const width = Number.parseInt(attrValue(tag, "width") ?? "", 10);
    const height = Number.parseInt(attrValue(tag, "height") ?? "", 10);
    if (Number.isFinite(width) && width > 0 && width < MIN_IMAGE_SIDE) continue;
    if (Number.isFinite(height) && height > 0 && height < MIN_IMAGE_SIDE) continue;

    // 懒加载站点常把真实地址放在 data-src 等属性里。
    let raw: string | null = null;
    for (const name of [
      "src",
      "data-src",
      "data-original",
      "data-lazy-src",
      "data-actualsrc",
    ]) {
      const value = attrValue(tag, name);
      if (value && value.trim() && !/^data:/i.test(value.trim())) {
        raw = value;
        break;
      }
    }
    push(raw);
  }

  return out;
}

/** og:image / twitter:image（整页任意位置，两种属性顺序都认），可多个（封面候补）。 */
function metaImagesFrom(html: string, baseUrl?: string): string[] {
  const out: string[] = [];
  for (const pattern of META_IMAGE_PATTERNS) {
    const match = pattern.exec(html);
    if (!match) continue;
    const url = imageUrlFrom(match[1], baseUrl);
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

/** 把候选图列表拆成封面 + 额外配图（去掉封面重复，最多 MAX_IMAGES 张）。 */
function pickImages(
  metaImages: string[],
  bodyImages: string[],
): Pick<ExtractedArticle, "image" | "images"> {
  const cover = metaImages[0] ?? bodyImages[0] ?? null;
  const seen = new Set<string>();
  const images: string[] = [];
  for (const url of bodyImages) {
    if (url === cover || seen.has(url)) continue;
    seen.add(url);
    images.push(url);
    if (images.length >= MAX_IMAGES) break;
  }
  return { image: cover, images };
}

/**
 * 正文优先级：`<article>` 内 `<p>` → `[data-component="text-block"]` 内 `<p>`
 * → 全页 `<p>`。前一级有合格段落就不再往下一级退。
 *
 * `baseUrl` 可选：正文 `<img>` 可能是相对地址，用它补全；抓取时传文章 URL。
 */
export function extractArticle(html: string, baseUrl?: string): ExtractedArticle {
  const title = titleFrom(html);
  const source = html.replace(/<!--[\s\S]*?-->/g, " ");
  const cleaned = withoutScripts(source);

  // 1) <article>…</article>（BBC / FotMob 等）。取所有 article 里段落最多的一段，
  //    避免页面顶部的小卡片 article 抢先命中。
  const articleScopes = [...cleaned.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/gi)];
  let paragraphs: string[] = [];
  /** 正文最佳容器，挑配图时优先从这里取，避免抓到页头/侧栏图片。 */
  let bodyScope = cleaned;
  for (const scope of articleScopes) {
    const candidate = paragraphsFrom(scope[1]);
    if (candidate.length > paragraphs.length) {
      paragraphs = candidate;
      bodyScope = scope[1];
    }
  }

  // 2) One Football 风格：每个段落一个 data-component="text-block" 容器。
  if (paragraphs.length === 0) {
    const blocks = cleaned.split(
      /<[a-z][^>]*\bdata-component\s*=\s*["']text-block["'][^>]*>/gi,
    );
    if (blocks.length > 1) {
      const seen = new Set<string>();
      for (const block of blocks.slice(1)) {
        for (const text of paragraphsFrom(block)) {
          if (seen.has(text)) continue;
          seen.add(text);
          paragraphs.push(text);
          if (paragraphs.length >= MAX_PARAGRAPHS) break;
        }
        if (paragraphs.length >= MAX_PARAGRAPHS) break;
      }
    }
  }

  // 3) 最后兜底：全页所有 <p>。
  if (paragraphs.length === 0) paragraphs = paragraphsFrom(cleaned);

  // 配图：封面优先 og:image / twitter:image（整页找），正文容器里的 <img> 作候补；
  // 正文配图只从正文容器取，避免抓到页头 logo / 侧栏广告图。
  const metaImages = metaImagesFrom(cleaned, baseUrl);
  const bodyImages = imagesFrom(bodyScope, baseUrl).filter(
    (url) => !metaImages.includes(url),
  );
  const { image, images } = pickImages(metaImages, bodyImages);

  return { title, paragraphs, image, images };
}

/* ------------------------------------------------------------------ *
 * 抓取
 * ------------------------------------------------------------------ */

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".");
  const octets = parts.map((part) => Number(part));
  const [a, b] = octets;

  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  // 前导 0 可能被系统按八进制解析（0177.0.0.1 = 127.0.0.1），一律视为可疑。
  if (parts.some((part) => part.length > 1 && part.startsWith("0"))) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved / broadcast
  return false;
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;

  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "local" || host.endsWith(".local")) return true;
  if (host === "metadata.google.internal") return true;

  // 纯十进制/十六进制主机名（`2130706433`、`0x7f000001`）等价于 127.0.0.1。
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;

  // 数字+点的各种 IPv4 简写（`127.1`、`0x7f.1`）只接受标准四段公网地址。
  if (/^[0-9.]+$/.test(host)) {
    return !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || isPrivateIpv4(host);
  }

  if (host.includes(":")) {
    // IPv6 loopback / unspecified / ULA / link-local / IPv4-mapped。
    if (host === "::" || host === "::1") return true;
    if (host.startsWith("fc") || host.startsWith("fd")) return true;
    if (/^fe[89ab]/.test(host)) return true;
    if (host.startsWith("::ffff:")) {
      const mapped = host.slice("::ffff:".length);
      return /^\d{1,3}(\.\d{1,3}){3}$/.test(mapped) ? isPrivateIpv4(mapped) : true;
    }
  }

  return false;
}

/** 只放行 http(s)，且目标必须是公网主机。 */
function safeHttpUrl(raw: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (isPrivateHost(parsed.hostname)) return null;
  return parsed;
}

/** 手动跟重定向，每一跳都重新做 SSRF 检查。 */
async function requestHtml(
  start: URL,
  signal: AbortSignal,
  userAgent: string = BROWSER_UA,
): Promise<Response | null> {
  let current = start;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await fetch(current, {
      redirect: "manual",
      cache: "no-store",
      signal,
      headers: {
        "User-Agent": userAgent,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-GB,en;q=0.9,zh-CN;q=0.8",
      },
    });

    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const next = new URL(res.headers.get("location") ?? "", current);
      const safe = safeHttpUrl(next.toString());
      if (!safe) return null;
      current = safe;
      continue;
    }

    return res;
  }

  return null;
}

/** 最多读 2 MB；超出部分直接丢弃，不把整页读进内存。 */
async function readCappedText(res: Response): Promise<string> {
  if (!res.body) return "";

  const charset = (() => {
    const match = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(
      res.headers.get("content-type") ?? "",
    );
    return match ? match[1].trim() : "utf-8";
  })();

  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset);
  } catch {
    decoder = new TextDecoder("utf-8");
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;

    const room = MAX_BYTES - total;
    if (room <= 0) {
      await reader.cancel().catch(() => undefined);
      break;
    }

    if (value.byteLength <= room) {
      chunks.push(value);
      total += value.byteLength;
    } else {
      chunks.push(value.subarray(0, room));
      total += room;
      await reader.cancel().catch(() => undefined);
      break;
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return decoder.decode(merged);
  } catch {
    return new TextDecoder("utf-8").decode(merged);
  }
}

/**
 * 抓取并解析一篇新闻。任何失败（非法 URL、私网、非 HTML、超时、0 段正文）
 * 都返回 null，调用方据此渲染降级页。
 */
/**
 * fotmob 的 `/embed/news/...` 只是壳页面，正文在合作方 iframe 里。
 * 取一次壳页面，把 iframe 的 src 当作真正的文章地址；只跟一跳。
 */
async function resolveEmbeddedArticle(url: URL): Promise<URL | null> {
  const isEmbed =
    /(^|\.)fotmob\.com$/i.test(url.hostname) && url.pathname.startsWith("/embed/news/");
  if (!isEmbed) return null;

  try {
    const res = await requestHtml(url, AbortSignal.timeout(FETCH_TIMEOUT_MS));
    if (!res || !res.ok) return null;
    const html = await readCappedText(res);
    const match = /<iframe[^>]+src=["']([^"']+)["']/i.exec(html ?? "");
    if (!match) return null;

    const decoded = match[1]
      .replace(/&amp;/g, "&")
      .replace(/&#x2F;/gi, "/")
      .replace(/&quot;/g, '"');
    return safeHttpUrl(new URL(decoded, url).toString());
  } catch {
    return null;
  }
}

/**
 * 抓取并解析一篇新闻。任何失败（非法 URL、私网、非 HTML、超时、0 段正文）
 * 都返回 null，调用方据此渲染降级页。
 */
export async function fetchArticle(
  url: string,
): Promise<ExtractedArticle | null> {
  let target = safeHttpUrl(url);
  if (target) {
    const embedded = await resolveEmbeddedArticle(target);
    if (embedded) target = embedded;
  }
  if (!target) return null;

  try {
    const res = await requestHtml(target, AbortSignal.timeout(FETCH_TIMEOUT_MS));
    if (!res || !res.ok) return null;

    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("text/html")) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }

    const html = await readCappedText(res);
    if (!html) return null;

    const parsed = extractArticle(html, target.toString());
    if (parsed.paragraphs.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * 标题补 “vs”
 *
 * 列表标题是由 `translateTitles` 逐条机翻出来的（缓存 news_zh，主键是新闻
 * id），模型偶尔会把 “A vs. B” 里的 vs 吞掉；随后 `postCleanZh` 的
 * squeezeCjkSpaces 会把两个相邻中文队名之间的空格合并，于是出现
 * 「布鲁日利物浦」这种粘连标题。这里用原文 URL 的英文 slug 反查队名词典，
 * 只需要把丢掉的分隔词补回来，不改动机翻出的其余译文。
 *
 * 只在「中文标题确实缺分隔词、URL 里确实是 -vs-、两边队名都能在词典里
 * 命中、且两个中文队名在标题中相邻」时才动手，其余一律原样返回。
 * ------------------------------------------------------------------ */

const TITLE_CJK = /[\u3400-\u9fff]/;
/** 中文标题里已经表达“对阵”的说法：有其一就认为没丢 vs。 */
const VS_SEPARATOR = /(?:vs\b|vs\.|对阵|对垒|迎战|遭遇|交手|碰面)/i;
/** 「A 球员评分 vs B」这类比分/评分标题允许把 vs 补在中间。 */
const RATING_GAP = /^(?:球员评分|评分|打分)$/;

/** 队名 → slug 用的小写连字形式（NFD 去音标后保留 a-z0-9）。 */
function slugName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

let teamSlugIndex: Map<string, string> | null = null;

/**
 * 英文 slug → 中文队名。`TEAM`（人工校订）覆盖 generated 词典，
 * 与页面其它地方的译名保持一致；首次调用时建索引，之后复用。
 */
function teamSlugDict(): Map<string, string> {
  if (teamSlugIndex) return teamSlugIndex;
  const dict = new Map<string, string>();
  for (const [en, zh] of Object.entries(generated.teams as Record<string, string>)) {
    dict.set(slugName(en), zh);
  }
  for (const [en, zh] of Object.entries(TEAM)) {
    dict.set(slugName(en), zh);
  }
  teamSlugIndex = dict;
  return dict;
}

/** 取出 URL 里带 “-vs-” 的那一段 slug（fotmob 形如 /embed/news/<id>/<slug>）。 */
function slugWithVs(pageUrl: string): string {
  let path = "";
  try {
    path = new URL(pageUrl).pathname;
  } catch {
    // 相对路径（世界新闻接口返回 /embed/news/...）直接按路径处理。
    path = pageUrl.split(/[?#]/)[0] ?? "";
  }

  const segments = path.split("/").filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (/(^|-)(?:vs)\.?(-|$)/i.test(segments[i])) return segments[i];
  }
  return "";
}

/** slug 里的队名在 vs 两侧的开头：取最长的、能命中词典的前缀。 */
function teamFromSlug(tokens: string[], dict: Map<string, string>): string {
  const max = Math.min(tokens.length, 6);
  for (let len = max; len >= 1; len -= 1) {
    const zh = dict.get(tokens.slice(0, len).join("-"));
    if (zh) return zh;
  }
  return "";
}

/**
 * 把标题里被机翻吞掉的 “vs” 补回来，例如
 * 「布鲁日利物浦：前瞻…」→「布鲁日 vs 利物浦：前瞻…」。
 * 无法确定两个队名时原样返回（绝不猜测）。
 */
export function restoreMissingVs(title: string, pageUrl?: string | null): string {
  const text = (title ?? "").trim();
  if (!text || !TITLE_CJK.test(text) || VS_SEPARATOR.test(text)) return text;
  if (!pageUrl) return text;

  const slug = slugWithVs(pageUrl);
  if (!slug) return text;

  const cut = slug.search(/(^|-)(?:vs)\.?(-|$)/i);
  if (cut < 0) return text;

  const dict = teamSlugDict();
  const left = teamFromSlug(slug.slice(0, cut).split("-").filter(Boolean), dict);
  const right = teamFromSlug(
    slug.slice(cut).replace(/^-?vs\.?-?/i, "").split("-").filter(Boolean),
    dict,
  );
  if (!left || !right || left === right) return text;

  const start = text.indexOf(left);
  if (start < 0) return text;
  const end = text.indexOf(right, start + left.length);
  if (end < 0) return text;

  const gap = text.slice(start + left.length, end);
  const head = text.slice(0, start + left.length);
  const tail = text.slice(end + right.length);

  if (gap === "" || gap === " ") return `${head} vs ${right}${tail}`;
  if (RATING_GAP.test(gap)) return `${head}${gap} vs ${right}${tail}`;
  return text;
}

/* ------------------------------------------------------------------ *
 * 标题一致性：列表标题 → 详情页 H1
 *
 * 列表卡片的标题来自 `translateTitles`（缓存 news_zh，主键是新闻 id），
 * 详情页 H1 原来自 `translateArticle` 整篇译文（缓存 articles，主键是
 * URL 的 sha1）——两套独立译文永远对不齐。列表链接已经把展示标题放进
 * `t` 参数，所以这里统一成「优先复用列表同源标题」。
 * ------------------------------------------------------------------ */

/** articles 行里与标题相关的字段（避免页面组件把整个 ArticleRow 传进来）。 */
export interface CachedTitle {
  title_zh?: string | null;
  title_en?: string | null;
}

/**
 * `t` 参数只有在是「像样的中文标题」时才拿来当 H1：`?lang=en` 浏览、
 * 裸链接、或旧缓存给的英文标题继续走下面的译文兜底。
 */
export function usableListTitle(raw: string): string {
  const text = (raw ?? "").trim();
  if (text.length < 2 || text === "新闻正文") return "";
  return TITLE_CJK.test(text) ? text : "";
}

/**
 * H1 取值优先级：列表同源标题 > 缓存中文 > 缓存英文 > 兜底。
 *
 * 列表同源标题原样返回（连空格都不动），这样「列表卡片上的字 = 详情页 H1」
 * 是严格相等；只有回退到缓存/译文标题时才顺手补回旧数据里丢掉的 “vs”。
 */
export function pickArticleTitle(
  listTitle: string,
  row: CachedTitle | null,
  fallbackTitle: string,
  pageUrl?: string | null,
): string {
  if (listTitle) return listTitle;
  const zh = (row?.title_zh ?? "").trim();
  if (zh) return restoreMissingVs(zh, pageUrl);
  const en = (row?.title_en ?? "").trim();
  if (en) return restoreMissingVs(en, pageUrl);
  return fallbackTitle;
}

/* ------------------------------------------------------------------ *
 * 新浪体育：中文文章正文
 *
 * 新浪文章页是服务端直出的（UTF-8），正文在 `<div class="article"
 * id="artibody">` 里；正文本身已是中文，`/article` 页面不需要再翻译。
 * ------------------------------------------------------------------ */

const SINA_ARTICLE_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const SINA_HOST_RE = /(^|\.)sports\.sina\.(?:com\.)?cn$/i;
/** 新浪的段落偏短（一句话一段），比 fotmob/SI 的 60 字门槛低得多。 */
const SINA_PARAGRAPH_MIN_CHARS = 10;
const SINA_PARAGRAPH_MAX_CHARS = 2_000;
const SINA_TITLE_MAX_CHARS = 300;

/** 责任编辑 / 原标题 / 版权声明 / 广告引导等页脚噪声。 */
const SINA_NOISE_RE =
  /^(责任编辑|原标题|来源[:：]|编辑[:：]|记者[:：]|声明|免责声明|相关新闻|相关阅读|返回顶部|分享到|点击|扫码|下载)|责任编辑|原标题|免责声明|未经授权禁止转载|新浪网独家|All Rights Reserved|新浪公司 版权所有/i;

/** 是否新浪体育的文章链接。 */
export function isSinaUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return SINA_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

/** 取正文容器的内容域：按 `<div>` / `</div>` 深度匹配到闭合标签。 */
function sinaBodyScope(html: string, startTagEnd: number): string {
  const rest = html.slice(startTagEnd);
  const tagRe = /<div\b[^>]*>|<\/div\s*>/gi;
  let depth = 1;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(rest)) !== null) {
    if (match[0][1] === "/") depth -= 1;
    else depth += 1;
    if (depth === 0) return rest.slice(0, match.index);
  }

  return rest.slice(0, 200_000);
}

function sinaTitleFrom(html: string): string | null {
  const h1 = /<h1\b[^>]*\bclass\s*=\s*["'][^"']*\bmain-title\b[^"']*["'][^>]*>([\s\S]*?)<\/h1\s*>/i.exec(
    html,
  );
  if (h1) {
    const title = cleanText(h1[1]);
    if (title) return title.slice(0, SINA_TITLE_MAX_CHARS);
  }

  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html);
  if (!titleTag) return null;

  const raw = cleanText(titleTag[1]);
  if (!raw) return null;

  // 新浪的 <title> 是「标题_频道_新浪竞技风暴_新浪体育_新浪网」这种链式后缀。
  const head = raw.split("_")[0]?.trim();
  const fallback = raw.replace(/[_\-|—]\s*(新浪体育|新浪网).*$/i, "").trim();
  return (head || fallback || raw).slice(0, SINA_TITLE_MAX_CHARS);
}

function sinaImageFrom(html: string): string | null {
  const patterns = [
    /<meta\b[^>]*\bproperty\s*=\s*["']og:image["'][^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*>/i,
    /<meta\b[^>]*\bname\s*=\s*["']twitter:image["'][^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*>/i,
    /"images"\s*:\s*\[[\s\S]{0,600}?(https?:\/\/n\.sinaimg\.cn\/[^"'\s\\<>]+)/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (!match) continue;
    const src = decodeEntities(match[1]).trim();
    if (/^https?:\/\//i.test(src)) return src;
  }

  return null;
}

/** 新浪正文配图：正文容器里的 `<img>`，过滤图标/小图，最多 `MAX_IMAGES + 1` 张。 */
function sinaImagesFrom(scope: string): string[] {
  const out: string[] = [];
  const imgRe = /<img\b[^>]*>/gi;
  const cleanScope = withoutScripts(scope);
  let match: RegExpExecArray | null;

  while ((match = imgRe.exec(cleanScope)) !== null && out.length < MAX_IMAGES + 1) {
    const tag = match[0];
    const width = Number.parseInt(attrValue(tag, "width") ?? "", 10);
    const height = Number.parseInt(attrValue(tag, "height") ?? "", 10);
    if (Number.isFinite(width) && width > 0 && width < MIN_IMAGE_SIDE) continue;
    if (Number.isFinite(height) && height > 0 && height < MIN_IMAGE_SIDE) continue;

    const url = imageUrlFrom(
      attrValue(tag, "src") ?? attrValue(tag, "data-src"),
      "https://sports.sina.com.cn/",
    );
    if (!url || out.includes(url)) continue;
    // 新浪文章配图都在 sinaimg.cn 上；其余多半是广告/第三方挂件。
    if (!/\.sinaimg\.cn\//i.test(url)) continue;
    out.push(url);
  }

  return out;
}

function sinaParagraphsFrom(scope: string): string[] {
  const out: string[] = [];
  const cleanScope = withoutScripts(scope);
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi;
  let previous = "";
  let match: RegExpExecArray | null;

  while ((match = pRe.exec(cleanScope)) !== null && out.length < MAX_PARAGRAPHS) {
    const text = cleanText(match[1]);
    if (text.length < SINA_PARAGRAPH_MIN_CHARS || text.length > SINA_PARAGRAPH_MAX_CHARS) {
      continue;
    }
    if (text === previous) continue;
    if (SINA_NOISE_RE.test(text)) continue;
    previous = text;
    out.push(text);
  }

  return out;
}

/** 从新浪文章页 HTML 提取标题/正文/配图，形状与 `fetchArticle` 一致。 */
export function extractSinaArticle(html: string): ExtractedArticle {
  const start =
    /<div\b[^>]*\bid\s*=\s*["']artibody["'][^>]*>/i.exec(html) ??
    /<div\b[^>]*\bclass\s*=\s*["'][^"']*\barticle\b[^"']*["'][^>]*>/i.exec(html);

  const scope = start ? sinaBodyScope(html, start.index + start[0].length) : "";
  const paragraphs = start ? sinaParagraphsFrom(scope) : [];

  const bodyImages = scope ? sinaImagesFrom(scope) : [];
  const cover = sinaImageFrom(html) ?? bodyImages[0] ?? null;
  const images = bodyImages.filter((url) => url !== cover).slice(0, MAX_IMAGES);

  return {
    title: sinaTitleFrom(html),
    paragraphs,
    image: cover,
    images,
  };
}

/** 抓取新浪文章页（必须带浏览器 UA）。任何失败返回 null。 */
export async function fetchSinaArticle(
  url: string,
): Promise<ExtractedArticle | null> {
  const target = safeHttpUrl(url.trim());
  if (!target || !isSinaUrl(target.toString())) return null;

  try {
    const res = await requestHtml(
      target,
      AbortSignal.timeout(FETCH_TIMEOUT_MS),
      SINA_ARTICLE_UA,
    );
    if (!res || !res.ok) return null;

    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("text/html")) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }

    const html = await readCappedText(res);
    if (!html) return null;

    const parsed = extractSinaArticle(html);
    if (parsed.paragraphs.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}
