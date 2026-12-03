/**
 * FotMob data client.
 *
 * All browser traffic goes through /api/fm/* (our own origin) which proxies to
 * www.fotmob.com. Two API namespaces exist upstream:
 *   /api/data/<x>   — the current, fast endpoints (matches, leagues, teams, …)
 *   /api/<x>        — legacy endpoints, only a few still answer (worldnews,
 *                     translationmapping); the rest are served from the page's
 *                     __NEXT_DATA__ payload instead.
 */

import { localImage } from "./imageCache";
import { fetchWithXmas } from "./fotmobXmas";

export const FM_ORIGIN = "https://www.fotmob.com";
export const IMG_ORIGIN = "https://images.fotmob.com";

export const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type Revalidate = number;

/**
 * 实体页 HTML 兜底的 payload 选择方式：
 * - 字符串：直接取页面 `__NEXT_DATA__.props.pageProps`（现有调用方，行为不变）；
 * - 对象：先抓 `path` 对应页面，再用 `pick(pageProps)` 取出嵌套 payload
 *   （team/league/player 页的 pageProps 是个大对象，真实数据藏在里面）。
 *   `pick` 返回 null/undefined 或抛错都视为兜底失败。
 */
export type PageFallback =
  | string
  | { path: string; pick?: (pageProps: unknown) => unknown };

/** Build an upstream URL from a proxy path such as `data/matches?date=20261111`. */
export function upstreamUrl(path: string): string {
  const clean = path.replace(/^\/+/, "");
  return `${FM_ORIGIN}/api/${clean}`;
}

/** Cache policy per endpoint family. Live data is short-lived, static data long. */
export function revalidateFor(path: string): Revalidate {
  const p = path.split("?")[0];
  if (p.includes("matchDetails")) return 20;
  if (p.includes("matches") || p.includes("tvlistings")) return 30;
  if (p.includes("search")) return 300;
  if (p.includes("leagueseasondeepstats")) return 3600;
  if (p.includes("translationmapping")) return 60 * 60 * 24;
  return 300;
}

/**
 * Round 37：上游偶发挂起时，未设超时的 fetch 会一直占着渲染/刷新流程，
 * 页面则继续吐旧快照。统一 9s 硬超时，超时等同网络失败、走既有降级逻辑。
 */
const FM_FETCH_TIMEOUT_MS = 9_000;

function fmSignal(): AbortSignal | undefined {
  try {
    return AbortSignal.timeout(FM_FETCH_TIMEOUT_MS);
  } catch {
    return undefined;
  }
}

async function direct(path: string, revalidate: Revalidate): Promise<Response> {
  // Round 40：上游 /api/data/* 加了 x-mas 签名门禁（无签名 401）。
  // 用 fetchWithXmas 统一注入签名，并在 401 bad-signature/build-too-old/code-expired
  // 时自动刷新常量/校正时钟后重试一次；FM_XMAS=0 时等价于旧的无签名行为。
  return fetchWithXmas(upstreamUrl(path), {
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/plain, */*",
      Referer: `${FM_ORIGIN}/`,
      "Accept-Language": "en-US,en;q=0.9",
    },
    next: { revalidate },
    signal: fmSignal(),
  });
}

/**
 * Read an endpoint from the server. Falls back to scraping the matching page's
 * Next.js `__NEXT_DATA__` payload when the JSON endpoint is gone (404/5xx).
 */
export async function fm<T = unknown>(
  path: string,
  opts: { pageFallback?: PageFallback; revalidate?: Revalidate } = {},
): Promise<T> {
  const revalidate = opts.revalidate ?? revalidateFor(path);

  // 运维开关：把它设成 1 可以整体模拟 fotmob 故障，用来验证备用源是否真的接管。
  if (process.env.FM_FORCE_FAIL === "1") throw new Error("fotmob disabled by FM_FORCE_FAIL");

  let res: Response | null = null;
  try {
    res = await direct(path, revalidate);
  } catch {
    // 超时/网络异常（AbortError、ECONNRESET 等）也要走下面的页面 HTML 兜底：
    // Next 16 的 ISR 页在运行时 fetch 抛错若直接冒泡，页面只会 500/404，
    // 而上游 JSON 接口 401 后本来就必须靠 /teams|players|leagues 页面数据救场。
  }

  if ((!res || !res.ok) && opts.pageFallback) {
    const fallback = opts.pageFallback;
    const scraped = await scrapeNextData<T>(
      typeof fallback === "string" ? fallback : fallback.path,
      typeof fallback === "string" ? undefined : fallback.pick,
    );
    if (scraped !== null) return scraped;
  }

  if (!res || !res.ok) {
    // 上游偶发抽风：再用同一条「可缓存」fetch 策略试一次（与 direct() 一致）。
    // 不能用 cache: "no-store"：ISR 静态页在运行时命中 no-store 会被 Next 16
    // 判成 dynamic 并抛 "Page changed from static to dynamic at runtime"。
    // revalidate 沿用本次调用的值（matches=30s / matchDetails=20s 仍是短缓存）。
    try {
      res = await fetchWithXmas(upstreamUrl(path), {
        headers: { "User-Agent": UA, Referer: `${FM_ORIGIN}/` },
        next: { revalidate },
        signal: fmSignal(),
      });
    } catch {
      // 重试也失败：交给下面的统一抛错。
    }
  }

  if (!res || !res.ok) throw new Error(`FotMob ${res ? res.status : "network error"} for ${path}`);
  return (await res.json()) as T;
}

/**
 * 强制回源取最新 JSON 原文（`cache: "no-store"`），供 `lib/entityData.ts` 的
 * 后台静默刷新使用：它不走 Next Data Cache，确保刷新拿到的是上游当前值。
 * 失败时抛错，调用方保留旧缓存。
 */
export async function fmRefresh(path: string): Promise<string> {
  const res = await fetchWithXmas(upstreamUrl(path), {
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/plain, */*",
      Referer: `${FM_ORIGIN}/`,
      "Accept-Language": "en-US,en;q=0.9",
    },
    cache: "no-store",
    signal: fmSignal(),
  });
  if (!res.ok) throw new Error(`FotMob ${res.status} for ${path}`);
  return res.text();
}

/**
 * Extract `props.pageProps` from an SSR page payload.
 *
 * 线上 HTML 是 `<script id="__NEXT_DATA__" type="application/json"
 * crossorigin="anonymous">`，属性顺序不固定、还会多出 crossorigin/nonce 等，
 * 所以不能写死整段属性串（旧正则会漏掉带 crossorigin 的线上页面，抓不到数据）。
 * 这里按「标签属性里出现 id="__NEXT_DATA__"」匹配；用 `\s` 而不是 `\b` 锚定
 * `id`，避免误命中 `data-id="__NEXT_DATA__"` 之类的干扰属性。
 *
 * `pick` 供实体页（team/league/player）使用：pageProps 是个大对象，真实 payload
 * 在嵌套字段里；`pick` 返回 null/undefined 或抛错都视为兜底失败（返回 null）。
 */
export async function scrapeNextData<T = unknown>(
  pagePath: string,
  pick?: (pageProps: unknown) => unknown,
): Promise<T | null> {
  try {
    const res = await fetch(`${FM_ORIGIN}${pagePath}`, {
      headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
      // 保持可缓存语义：ISR 页里不能用 no-store（否则运行时 static→dynamic 崩溃）。
      next: { revalidate: 60 },
      signal: fmSignal(),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const m = html.match(
      /<script\b[^>]*\sid\s*=\s*["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
    );
    if (!m) return null;
    const data = JSON.parse(m[1]) as { props?: { pageProps?: unknown } } | null;
    const pageProps = data?.props?.pageProps ?? null;
    if (pageProps === null) return null;
    if (!pick) return pageProps as T;
    const picked = pick(pageProps);
    return picked === null || picked === undefined ? null : (picked as T);
  } catch {
    return null;
  }
}

/**
 * 从页面内联的 Next.js flight 数据里取出某个对象。
 * `playerData` 接口自 2026-11 起不再返回 `firstSeasonStats`（上游 500），
 * 但球员页的 HTML 里仍带着完整的 `"firstSeasonStats":{...}`，用括号配对截出来。
 */
function extractEmbeddedJson(html: string, marker: string): unknown | null {
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const start = html.indexOf("{", at);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1)) as unknown;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** 球员详细数据（百分位条形图）兜底：抓 fotmob 球员页内联的 `firstSeasonStats`。 */
export async function scrapePlayerStats<T>(id: string | number): Promise<T | null> {
  try {
    const res = await fetch(`${FM_ORIGIN}/players/${id}/stats`, {
      headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const embedded = (extractEmbeddedJson(html, '"firstSeasonStats":') ??
      extractEmbeddedJson(html, '"firstSeasonStats" :')) as Record<string, unknown> | null;

    // `firstSeasonStats` 里的 `statsSection`（百分位条形图）在上游 JSON 里被砍掉后，
    // 页面 HTML 里仍保留一份；单独抠出来再合并，避免整块配平失败时一起丢掉。
    if (embedded && !embedded.statsSection) {
      const section = extractEmbeddedJson(html, '"statsSection":');
      if (section) return { ...embedded, statsSection: section } as T;
    }
    return embedded as T | null;
  } catch {
    return null;
  }
}

/* ------------------------------- helpers -------------------------------- */

/**
 * Upstream only publishes two variants: `{id}_small.png` (list rows) and
 * `{id}.png` (hero size). There is no `_big` — asking for it 403s.
 *
 * `nf=1` 只对队徽生效：`/api/img` 对内容图（新闻封面等）在上游 4xx 时会回一张
 * 透明的 200 SVG 占位，`<img>` 当它是加载成功、`onError` 永远不触发，赛程行里
 * 就留下看不见的空框。队徽需要真实失败信号去走 `<TeamCrest>` 的首字盾牌兜底，
 * 所以这里带上 `nf=1`，代理对这种「图确实没有」回真 404（且 no-store）。
 */
export const teamLogo = (id: number | string, size: "small" | "big" = "small") => {
  const proxied = localImage(
    size === "big"
      ? `${IMG_ORIGIN}/image_resources/logo/teamlogo/${id}.png`
      : `${IMG_ORIGIN}/image_resources/logo/teamlogo/${id}_small.png`,
  );
  if (!proxied.includes("/api/img?")) return proxied;
  return `${proxied}&nf=1`;
};

export const leagueLogo = (id: number | string) =>
  localImage(`${IMG_ORIGIN}/image_resources/logo/leaguelogo/${id}.png`);

export const playerImage = (id: number | string) =>
  localImage(`${IMG_ORIGIN}/image_resources/playerimages/${id}.png`);

export const countryFlag = (ccode: string) =>
  localImage(`https://images.fotmob.com/image_resources/flags/${ccode.toLowerCase()}.svg`);

/** yyyymmdd in local time */
export function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export function shiftDate(base: string, days: number): string {
  const d = new Date(
    Number(base.slice(0, 4)),
    Number(base.slice(4, 6)) - 1,
    Number(base.slice(6, 8)),
  );
  d.setDate(d.getDate() + days);
  return ymd(d);
}

/* -------------------------------- types --------------------------------- */

export interface FmTeamRef {
  id: number;
  name: string;
  score?: number;
  imageUrl?: string;
  pageUrl?: string;
}

export interface FmStatus {
  utcTime: string;
  started: boolean;
  finished: boolean;
  cancelled: boolean;
  reason?: { short?: string; long?: string };
  scoreStr?: string;
  liveTime?: { short?: string; long?: string; maxTime?: number };
  halfs?: Record<string, string>;
  periodLength?: number;
}

export interface FmMatch {
  id: number;
  leagueId: number;
  home: FmTeamRef;
  away: FmTeamRef;
  status: FmStatus;
  statusId?: number;
  time?: string;
  timeTS?: number;
  tournamentStage?: string;
}

export interface FmLeagueGroup {
  id: number;
  primaryId?: number;
  name: string;
  ccode: string;
  parentLeagueId?: number;
  matches: FmMatch[];
  localRank?: number;
  internalRank?: number;
}

export interface FmMatchesResponse {
  leagues: FmLeagueGroup[];
  date: string;
  systemMessage?: unknown;
}

export interface FmLeague {
  details: {
    id: number;
    name: string;
    country?: string;
    ccode?: string;
    seasons?: { id: number; name: string }[];
    selectedSeason?: string;
    latestSeason?: string;
    isCurrentSeason?: boolean;
    type?: string;
  };
  table?: {
    data?: {
      legend?: { title: string; tKey: string; color: string; indices: number[] }[];
      table?: Record<string, FmTableRow[]>;
    };
    teamForm?: Record<string, string[]>;
  }[];
  matches?: {
    allMatches?: FmMatch[];
    currentRound?: { round: string; matches: FmMatch[] };
    nextRound?: { round: string; matches: FmMatch[] };
    prevRound?: { round: string; matches: FmMatch[] };
  };
  stats?: {
    players?: Record<string, FmStatLeader[]>;
    teams?: FmStatLeader[];
  };
  transfers?: {
    data?: { fromClub: string; toClub: string; fee: string; playerName: string; date: string }[];
  };
}

export interface FmTableRow {
  id: number;
  name: string;
  shortName?: string;
  idx: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  scoresStr: string;
  goalConDiff: number;
  pts: number;
  qualified?: string | null;
  deduction?: number | null;
  teamId?: number;
  pageUrl?: string;
}

export interface FmStatLeader {
  id: number;
  name: string;
  value: number;
  teamId?: number;
  teamName?: string;
  participantName?: string;
  rank?: number;
}
