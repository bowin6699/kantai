/**
 * Hoofoot 详情页 → 站内播放（Cloudflare Worker HLS 代理）解析。
 *
 * 设计要点（2026-11 实测 hoofoot.net，含阿里云生产机复测）：
 *  - 比赛集锦详情页（约 430KB 静态 HTML，普通 fetch 200，无需 Cookie）里有若干
 *    `<button … data-token="r2:<videoId>" …>LABEL</button>`，每个按钮是一路可选
 *    视频，LABEL 是清晰度 / 解说标注（`EXT`、`S-EXT`、`SH`、`S-EXT ES`…）。
 *  - 视频流由 Cloudflare Worker `NEXT_PUBLIC_HL_PROXY_BASE` 代理，路径与上游一致：
 *      `${BASE}/videos/<videoId>/master.m3u8`
 *      `${BASE}/videos/<videoId>/<quality>/index.m3u8`
 *      `${BASE}/videos/<videoId>/<quality>/seg_XXXX.ts`
 *    所以这里只需要从详情页拿到 videoId 并拼 master URL，不碰 m3u8 内容。
 *  - 首选英文完整集锦：`EXT` > `S-EXT` > 其它含 `EXT` 且不带 `ES/FR/DE/IT/PT`
 *    本地化标注的 > 其余第一个。`variants` 始终把 preferred 排在最前。
 *  - 版本可播性回退：Worker 上个别 videoId 可能 404（上游删除 / 转码失败），
 *    解析出多路版本后，按同一优先级依次探测 `master.m3u8`（`Range: bytes=0-0`，
 *    200/206 视为可播），取第一路可播版本作为 preferred；全部明确 404/410 才
 *    返回 `no_playable_variant`。探测是 best-effort：网络错误 / 超时 / 5xx /
 *    Worker 拒绝服务端请求（401/403）都退回「按优先级选」，绝不让探测拖垮播放入口。
 *  - 详情页跨境抓取耗时波动大（实测 5–11s，生产机曾 20s+ 才收到几十 KB），
 *    所以首次超时放宽到 20s；为了让首字节后尽快返回，body 采用流式读取，
 *    凑够 3 个 `data-token` 按钮或读满 300KB 即主动断开（实测按钮集中在约
 *    239–241KB 处，提前断开可省掉约 40% 流量）。失败后 10s 预算再试 1 次。
 *  - 成功结果写 SQLite（30 天），命中缓存时一次外网请求都不发；`fetch_failed`
 *    / `no_video` / `no_playable_variant` 都不写负缓存（视频刚上传时详情页可能
 *    短暂没有按钮，下次应该重试）。
 *  - 任何异常都收敛成 `{ ok:false, reason }`，绝不 throw。
 */
import {
  getHighlightStreamRow,
  upsertHighlightStreamRow,
} from "../db";
import type {
  HighlightStreamResult,
  HighlightStreamVariant,
} from "../highlights";

/* ------------------------------------------------------------------ *
 * 常量
 * ------------------------------------------------------------------ */

const HOOFOOT_PAGE_PREFIX = "https://hoofoot.net/full-matches/";
const HOOFOOT_REFERER = "https://hoofoot.net/";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * 详情页 ~435KB，且生产机到 Cloudflare 的跨境链路波动很大（实测单次 5–11s，
 * 慢的时候 25s 才收到几十 KB；还有约 1/12 的场次会中途被重置连接）。
 * 因此按「首次 20s → 退避 0.6s 后 10s → 退避 1.4s 后 12s」最多尝试 3 次，
 * 三次全失败才返回 `fetch_failed`（不写负缓存，下次仍会重试）。
 */
const DETAIL_ATTEMPTS: ReadonlyArray<{ timeoutMs: number; delayBeforeMs: number }> = [
  { timeoutMs: 20_000, delayBeforeMs: 0 },
  { timeoutMs: 10_000, delayBeforeMs: 600 },
  { timeoutMs: 12_000, delayBeforeMs: 1_400 },
];

/** 有按钮的详情页一般 3 路版本（EXT / S-EXT / SH），凑够 3 个就可以早停。 */
const DETAIL_EARLY_STOP_TOKENS = 3;

/** 实测按钮集中在约 239–241KB；读满 300KB 还没凑够按钮就当作没有。 */
const DETAIL_EARLY_STOP_CHARS = 300_000;

/**
 * Worker 探测超时：生产服务器到 Cloudflare 也可能极慢（实测 12s 无响应），
 * 探测只是 best-effort 优化，2.5s 不回应就按「未知 → 可播」处理，不拖住接口。
 */
const PROBE_TIMEOUT_MS = 2_500;

/** Worker 只放行 Origin/Referer 含 kantai.bwin369.fun 的请求（需两个都带才稳）。 */
const PROBE_ORIGIN = "https://kantai.bwin369.fun";
const PROBE_REFERER = "https://kantai.bwin369.fun/";

/** 按钮文案里的本地化标注（西班牙语 / 法语 / 德语 / 意大利语 / 葡语解说）。 */
const LOCALIZED_LABEL_RE = /\b(?:ES|FR|DE|IT|PT)\b/;

/**
 * 视频按钮：`data-token="r2:<videoId>"` 开始，跳过剩余属性，取标签文本到下一个 `<`。
 * 实测：`data-token="r2:rxi79imwwge4" data-fb aria-selected="true">S-EXT</button>`。
 */
const VIDEO_TOKEN_RE = /data-token="r2:([^"]+)"[^>]*>([^<]*)</g;

/** 早停判断用的轻量计数（只数 `data-token="r2:` 出现次数）。 */
const VIDEO_TOKEN_MARKER_RE = /data-token="r2:/g;

/* ------------------------------------------------------------------ *
 * 解析
 * ------------------------------------------------------------------ */

/** 按钮文案清洗：去标签、解常见实体、合并空白、转大写；空文案用 `vN` 兜底。 */
function cleanLabel(raw: string | undefined, index: number): string {
  const text = (raw ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
  return text || `v${index + 1}`;
}

/** 英文完整集锦优先级：4 = `EXT`，3 = `S-EXT`，2 = 其它英文 EXT，1 = 本地化 EXT，0 = 其它。 */
function variantRank(label: string): number {
  if (label === "EXT") return 4;
  if (label === "S-EXT") return 3;
  if (label.includes("EXT") && !LOCALIZED_LABEL_RE.test(label)) return 2;
  if (label.includes("EXT")) return 1;
  return 0;
}

/** 从详情页 HTML 解析所有视频版本（同一 videoId 只留第一次出现的那条）。 */
function parseVariants(
  html: string,
  proxyBase: string,
): HighlightStreamVariant[] {
  const byVideoId = new Map<string, HighlightStreamVariant>();
  VIDEO_TOKEN_RE.lastIndex = 0;
  let match = VIDEO_TOKEN_RE.exec(html);
  while (match) {
    const videoId = match[1].trim();
    if (videoId && !byVideoId.has(videoId)) {
      byVideoId.set(videoId, {
        label: cleanLabel(match[2], byVideoId.size),
        videoId,
        masterUrl: `${proxyBase}/videos/${videoId}/master.m3u8`,
      });
    }
    match = VIDEO_TOKEN_RE.exec(html);
  }
  return [...byVideoId.values()];
}

/**
 * 按优先级排序（与 `pickPreferred` 同一规则，`sort` 稳定 → 同 rank 保持详情页顺序）。
 * 用于版本可播性探测：先试优先级最高的，再依次回退。
 */
function rankVariants(
  variants: HighlightStreamVariant[],
): HighlightStreamVariant[] {
  return variants
    .map((variant, index) => ({
      variant,
      index,
      rank: variantRank(variant.label),
    }))
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .map((entry) => entry.variant);
}

/** 选首选版本：优先级最高者，同优先级取 DOM 里靠前的（`sort` 稳定）。 */
function pickPreferred(
  variants: HighlightStreamVariant[],
): HighlightStreamVariant {
  return rankVariants(variants)[0] ?? variants[0];
}

/** 把 preferred 排到最前，其余保持详情页顺序。 */
function orderVariants(
  variants: HighlightStreamVariant[],
  preferred: HighlightStreamVariant,
): HighlightStreamVariant[] {
  return [
    preferred,
    ...variants.filter((variant) => variant.videoId !== preferred.videoId),
  ];
}

/* ------------------------------------------------------------------ *
 * 详情页抓取（20s 首次 + 10s 重试，流式早停）
 * ------------------------------------------------------------------ */

/** 累计字符串里出现几个 `data-token="r2:` 按钮。 */
function countVideoTokens(html: string): number {
  let count = 0;
  VIDEO_TOKEN_MARKER_RE.lastIndex = 0;
  while (VIDEO_TOKEN_MARKER_RE.exec(html)) count += 1;
  return count;
}

/**
 * 流式读取详情页 body：凑够 `DETAIL_EARLY_STOP_TOKENS` 个按钮或读满
 * `DETAIL_EARLY_STOP_CHARS` 就主动断开，避免为页面尾部无关内容继续下载。
 * 整体超时由 `fetch` 的 `AbortSignal.timeout` 兜底（超时会让 `read()` 抛错）。
 */
async function readDetailBody(response: Response): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let html = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (
        countVideoTokens(html) >= DETAIL_EARLY_STOP_TOKENS ||
        html.length >= DETAIL_EARLY_STOP_CHARS
      ) {
        break;
      }
    }
    html += decoder.decode();
  } finally {
    // 早停 / 超时 / 异常都不打算再读：主动断开，释放连接。
    try {
      await reader.cancel();
    } catch {
      // 已经关闭时 cancel 会 reject，忽略即可。
    }
  }
  return html;
}

/** 抓一次详情页；超时 / 网络异常 / 5xx / 空 body 抛错或返回 null，由调用方决定是否重试。 */
async function fetchDetailOnce(
  page: string,
  timeoutMs: number,
): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch(page, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
        referer: HOOFOOT_REFERER,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.warn(`[hoofootStream] detail fetch failed: ${reason}`);
    return null;
  }

  if (!response.ok) {
    console.warn(`[hoofootStream] detail responded ${response.status}`);
    // 5xx / 429 可能是瞬时故障，值得重试；4xx 直接放弃。
    if (response.status >= 500 || response.status === 429) {
      throw new Error(`detail responded ${response.status}`);
    }
    return null;
  }

  try {
    const html = await readDetailBody(response);
    if (!html) {
      throw new Error("detail returned an empty body");
    }
    return html;
  } catch (error) {
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.warn(`[hoofootStream] detail body read failed: ${reason}`);
    return null;
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    if (ms <= 0) {
      resolve();
      return;
    }
    setTimeout(resolve, ms);
  });

/**
 * 抓详情页：最多尝试 3 次（20s → 10s → 12s，带短退避）。
 * 返回 null 表示全部失败（`fetch_failed`，不写负缓存）。
 */
async function fetchDetailHtml(page: string): Promise<string | null> {
  for (let index = 0; index < DETAIL_ATTEMPTS.length; index += 1) {
    const attempt = DETAIL_ATTEMPTS[index];
    if (attempt.delayBeforeMs > 0) await sleep(attempt.delayBeforeMs);
    const html = await fetchDetailOnce(page, attempt.timeoutMs).catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(`[hoofootStream] detail attempt ${index + 1} retryable failure: ${reason}`);
      return null;
    });
    if (html) return html;
    console.warn(`[hoofootStream] detail attempt ${index + 1}/${DETAIL_ATTEMPTS.length} failed`);
  }
  console.warn("[hoofootStream] detail fetch failed after all attempts");
  return null;
}

/* ------------------------------------------------------------------ *
 * 版本可播性探测（Worker master.m3u8）
 * ------------------------------------------------------------------ */

/**
 * 单路探测结论：
 *  - `playable`   200/206，明确可播；
 *  - `unplayable` 404/410，Worker 明确没有这个 videoId；
 *  - `blocked`    401/403，Worker 拒绝服务端请求（白名单 / WAF），不据此判不可播；
 *  - `unknown`    超时 / 网络错误 / 其它状态码，best-effort 视为可播。
 */
type MasterProbeOutcome = "playable" | "unplayable" | "blocked" | "unknown";

/** 用 `Range: bytes=0-0` GET master.m3u8，只看状态码，不下载 playlist。 */
async function probeMasterUrl(masterUrl: string): Promise<MasterProbeOutcome> {
  try {
    const response = await fetch(masterUrl, {
      method: "GET",
      headers: {
        "user-agent": USER_AGENT,
        range: "bytes=0-0",
        origin: PROBE_ORIGIN,
        referer: PROBE_REFERER,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: "no-store",
    });
    const status = response.status;
    try {
      // 只关心状态码：立刻释放连接，别把 playlist / 404 HTML 读进来。
      await response.body?.cancel();
    } catch {
      // body 已关闭，忽略。
    }
    if (status === 200 || status === 206) return "playable";
    if (status === 404 || status === 410) return "unplayable";
    if (status === 401 || status === 403) {
      console.warn(`[hoofootStream] worker probe rejected server request (${status}), keep priority order`);
      return "blocked";
    }
    console.warn(`[hoofootStream] worker probe got ${status}, treat as playable (best effort)`);
    return "unknown";
  } catch (error) {
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.warn(`[hoofootStream] worker probe failed, treat as playable (best effort): ${reason}`);
    return "unknown";
  }
}

/**
 * 版本选择结论：
 *  - `picked`  选中某一路（明确 200/206，或探测未知时按优先级选）；
 *  - `blocked` Worker 拒绝服务端探测，退回原有「按优先级选」逻辑；
 *  - `none`    所有版本都明确 404/410，需要返回 `no_playable_variant`。
 */
type PlayableSelection =
  | { kind: "picked"; preferred: HighlightStreamVariant; probed: boolean }
  | { kind: "blocked" }
  | { kind: "none" };

/** 按优先级依次探测，返回第一路可播版本；探测本身永不 throw。 */
async function selectPlayableVariant(
  variants: HighlightStreamVariant[],
): Promise<PlayableSelection> {
  for (const variant of rankVariants(variants)) {
    const outcome = await probeMasterUrl(variant.masterUrl);
    if (outcome === "playable") {
      return { kind: "picked", preferred: variant, probed: true };
    }
    if (outcome === "unknown") {
      return { kind: "picked", preferred: variant, probed: false };
    }
    if (outcome === "blocked") {
      return { kind: "blocked" };
    }
    // unplayable → 继续试下一路。
  }
  return { kind: "none" };
}

/* ------------------------------------------------------------------ *
 * 代理配置
 * ------------------------------------------------------------------ */

/** `NEXT_PUBLIC_HL_PROXY_BASE` 去掉首尾空白 + 结尾 `/`；未配置返回 null。 */
function readProxyBase(): string | null {
  const raw = process.env.NEXT_PUBLIC_HL_PROXY_BASE?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

/* ------------------------------------------------------------------ *
 * 对外入口
 * ------------------------------------------------------------------ */

/**
 * 解析一场比赛的站内播放视频流。
 *
 * @param pageUrl hoofoot 详情页绝对 URL（`https://hoofoot.net/full-matches/…`）
 *
 * 返回（`reason` 均为稳定枚举，供前端降级判断）：
 *  - `bad_page_url`         pageUrl 不是 hoofoot 详情页；
 *  - `no_proxy`             `NEXT_PUBLIC_HL_PROXY_BASE` 未配置；
 *  - `fetch_failed`         详情页两次抓取都失败（超时 / 非 2xx / 网络异常，不写负缓存）；
 *  - `no_video`             详情页里没有 `data-token="r2:…"` 视频按钮（不写负缓存）；
 *  - `no_playable_variant`  解析出多路版本，但 Worker 对每一路都明确 404/410
 *                           （失败结果里附带 `variants` 便于排障；不写负缓存）。
 *
 * 成功时带 `cached`：`true` 表示命中 SQLite（30 天内），本轮没有请求外网。
 */
export async function resolveHighlightStream(
  pageUrl: string,
  opts: { fresh?: boolean } = {},
): Promise<HighlightStreamResult> {
  const page = typeof pageUrl === "string" ? pageUrl.trim() : "";
  if (!page.startsWith(HOOFOOT_PAGE_PREFIX)) {
    return { ok: false, reason: "bad_page_url" };
  }

  const proxyBase = readProxyBase();
  if (!proxyBase) {
    return { ok: false, reason: "no_proxy" };
  }

  // 1) SQLite 缓存：30 天内命中就直接返回，一次外网请求都不发（不重复探测）。
  //    `fresh`（?refresh=1）跳过缓存：播放端遇到 403/412 时用它换一批新视频 id。
  try {
    const row = opts.fresh ? null : getHighlightStreamRow(page);
    if (row) {
      const preferred =
        row.variants.find((variant) => variant.videoId === row.videoId) ??
        row.variants[0];
      return {
        ok: true,
        preferred,
        variants: orderVariants(row.variants, preferred),
        cached: true,
      };
    }
  } catch (error) {
    // 读缓存失败只降级成「重新抓」，不影响播放入口。
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[hoofootStream] cache read failed: ${reason}`);
  }

  // 2) 抓详情页（~435KB 静态 HTML；20s 首次 + 10s 重试，流式早停）。
  const html = await fetchDetailHtml(page);
  if (!html) {
    return { ok: false, reason: "fetch_failed" };
  }

  // 3) 解析视频按钮（解析不到不写负缓存：视频刚上传时可能还没有按钮）。
  const variants = parseVariants(html, proxyBase);
  if (variants.length === 0) {
    console.warn("[hoofootStream] no r2 video token found");
    return { ok: false, reason: "no_video" };
  }

  // 4) 版本可播性回退：按 EXT > S-EXT > … 依次探测 Worker master，取第一路可播的。
  //    探测 best-effort：Worker 拒服务端 / 网络异常时保留原有优先级逻辑。
  const fallbackPreferred = pickPreferred(variants);
  const selection = await selectPlayableVariant(variants);
  if (selection.kind === "none") {
    console.warn("[hoofootStream] every variant is unplayable on worker");
    return {
      ok: false,
      reason: "no_playable_variant",
      variants: orderVariants(variants, fallbackPreferred),
    };
  }

  const preferred =
    selection.kind === "picked" ? selection.preferred : fallbackPreferred;
  const ordered = orderVariants(variants, preferred);

  // 5) 写缓存（DB 异常静默：本次播放不受影响，下次重新抓）。
  try {
    upsertHighlightStreamRow({
      pageUrl: page,
      videoId: preferred.videoId,
      variants: ordered,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[hoofootStream] cache write failed: ${reason}`);
  }

  return { ok: true, preferred, variants: ordered, cached: false };
}
