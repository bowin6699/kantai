/**
 * FotMob 请求签名（x-mas / fotmob-client）—— Round 40。
 *
 * 背景：2026-12 起上游 `/api/data/*` 新增 `x-mas` 签名头门禁，无签名一律
 * `401` 且响应头带 `x-mas-rejected: missing`；`pub.fotmob.com` 的 DB 接口
 * 则要求 `fotmob-client` 头。签名算法来自 FotMob 前端 `_app-<hash>.js`：
 *
 *   x-mas = btoa(UTF8(JSON.stringify({
 *     body: { url, code: Date.now() + skew, foo, buildTime },
 *     signature: md5(JSON.stringify(body) + salt).toUpperCase(),
 *   })))
 *   fotmob-client = md5(UTC yyyyMMdd + "nnarbfotmob").toUpperCase()
 *
 * 线上 bundle 实测（`static.fotmob.com/_next/static/chunks/pages/_app-*.js`）：
 * `foo:"production:<40位版本号>"`、`buildTime:"<13位毫秒>"`、`salt` 紧跟在
 * `` `${JSON.stringify(body)}` `` 模板串后（64 位小写 hex）。
 *
 * 设计：
 * - 冷启动直接用 `DEFAULT_XMAS_CONSTANTS`（已实测 200 的生产常量），**不出网**；
 * - 只有上游 401 报 `bad-signature` / `build-too-old` 时才懒抓 bundle 刷新常量，
 *   并受 `REFRESH_MIN_INTERVAL_MS`（30s）节流 + 进程内单飞约束；
 * - `code-expired` 用上游 `date` 响应头校正本地时钟（±1h 截断）；
 * - 所有对外函数都不抛错，失败最多 `console.warn` 一次，避免 401 风暴刷屏；
 * - 不 import 任何 Node 内置模块：`lib/fotmob.ts` 会被客户端组件 import，
 *   这里用纯 JS md5/base64，避免把 `node:crypto` 带进浏览器 bundle，也避免
 *   与 `lib/fotmob.ts` 形成循环依赖。
 */

/** x-mas 签名所需的全部常量（version 仅供观测/日志，不进入签名体）。 */
export interface XmasConstants {
  foo: string;
  buildTime: string;
  salt: string;
  version: string;
}

/** 已由主 Agent 逆向后在线上实测验证过的生产常量；冷启动/提取失败时兜底。 */
export const DEFAULT_XMAS_CONSTANTS: XmasConstants = {
  foo: "production:209cc7cf6914ff1861d761c688b4e41373288c51",
  buildTime: "1796135052330",
  salt: "78857cb2c2a2f49ae6a2fdb7e4046c4099caa8e06da4950a30da923a85ac247e",
  version: "209cc7cf6914ff1861d761c688b4e41373288c51",
};

/** 强制刷新常量的最小间隔：30s 内最多出网抓一次 bundle。 */
export const REFRESH_MIN_INTERVAL_MS = 30_000;

/** code-expired 时钟校正的上限：±1 小时（与线上 bundle 的 36e5 一致）。 */
const MAX_SKEW_MS = 60 * 60_000;

/** 首页 / bundle 两次抓取各自的硬超时。 */
const EXTRACT_TIMEOUT_MS = 9_000;

const FM_PAGE_URL = "https://www.fotmob.com/";

/** 与 lib/fotmob.ts 的 UA 保持一致；故意复制一份，避免循环依赖。 */
const XMAS_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** 从首页 HTML 里定位当前部署的 `_app` chunk（线上是绝对 static 域名）。 */
const APP_CHUNK_RE =
  /(?:https:\/\/static\.fotmob\.com)?\/_next\/static\/chunks\/pages\/_app-[0-9a-f]+\.js/;

/* ---------------------------------------------------------------- 进程内状态 */

interface XmasState {
  constants: XmasConstants;
  skewMs: number;
  lastRefreshAt: number;
}

let state: XmasState = {
  constants: DEFAULT_XMAS_CONSTANTS,
  skewMs: 0,
  lastRefreshAt: 0,
};

/** 单飞：并发的 401 自助只触发一次 bundle 抓取。 */
let loading: Promise<XmasConstants> | null = null;

/** resetXmasCache() 的代际号：复位前发起的异步提交必须被丢弃。 */
let generation = 0;

/** console.warn 全进程只打一次，避免 401 风暴时刷屏。 */
let warned = false;

function warnOnce(scope: string, err: unknown): void {
  if (warned) return;
  warned = true;
  const message = err instanceof Error ? err.message : String(err);
  console.warn(`[fotmobXmas] ${scope}: ${message}`);
}

/** FM_XMAS=0 时签名层整体退化为「不注入任何头」（等价旧的无签名行为）。 */
function xmasEnabled(): boolean {
  try {
    return typeof process === "undefined" || process.env?.FM_XMAS !== "0";
  } catch {
    return true;
  }
}

/* --------------------------------------------------------------------- md5 */
/* 纯 JS 实现（RFC 1321）：x-mas 的 signature 是 md5(JSON + salt) 的大写 hex。 */

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9,
  14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15,
  21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

/** K[i] = floor(abs(sin(i + 1)) * 2^32)，标准 md5 常量表。 */
const MD5_K = Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 0x1_0000_0000),
);

function rotl32(value: number, count: number): number {
  return ((value << count) | (value >>> (32 - count))) | 0;
}

function wordToHexLE(word: number): string {
  let hex = "";
  for (let i = 0; i < 4; i += 1) {
    hex += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, "0");
  }
  return hex;
}

function utf8Bytes(input: string): Uint8Array {
  return new TextEncoder().encode(input);
}

/** md5 → 32 位小写十六进制。输入按 UTF-8 编码，与 node:crypto 默认一致。 */
function md5Hex(input: string): string {
  const message = utf8Bytes(input);
  const length = message.length;
  // 补位：0x80 + 0x00… + 64bit 小端 bit 长度；总长向上取 64 的倍数。
  const paddedLength = (((length + 8) >> 6) + 1) * 64;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(message);
  buffer[length] = 0x80;
  const view = new DataView(buffer.buffer);
  const bitLength = length * 8;
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x1_0000_0000), true);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  const words = new Int32Array(16);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      words[i] = view.getUint32(offset + i * 4, true);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    for (let i = 0; i < 64; i += 1) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      f = (f + a + MD5_K[i] + words[g]) | 0;
      a = d;
      d = c;
      c = b;
      b = (b + rotl32(f, MD5_SHIFTS[i])) | 0;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
  }

  return wordToHexLE(h0) + wordToHexLE(h1) + wordToHexLE(h2) + wordToHexLE(h3);
}

function md5Upper(input: string): string {
  return md5Hex(input).toUpperCase();
}

/* ------------------------------------------------------------------ base64 */
/* 线上 bundle 是 btoa(Array.from(TextEncoder().encode(json), c => String.fromCharCode(c)).join(""))，
 * 即「UTF-8 字节 → 标准 base64」；这里用同一语义的纯 JS 实现。 */

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64Encode(input: string): string {
  const bytes = utf8Bytes(input);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triple >>> 18) & 63];
    out += BASE64_ALPHABET[(triple >>> 12) & 63];
    out += hasB1 ? BASE64_ALPHABET[(triple >>> 6) & 63] : "=";
    out += hasB2 ? BASE64_ALPHABET[triple & 63] : "=";
  }
  return out;
}

/* ------------------------------------------------------------------ 常量提取 */

/**
 * version 不在签名体里，只用于观测：线上 `foo` 形如 `production:<40位版本号>`，
 * 版本号就是 `production:` 之后那一段（注意它不是 `_app-<hash>` 的 16 位 chunk hash）。
 */
function deriveVersion(foo: string, source: string): string {
  const colon = foo.lastIndexOf(":");
  const suffix = colon >= 0 ? foo.slice(colon + 1).trim() : "";
  if (/^[0-9a-f]{6,}$/i.test(suffix)) return suffix;
  const fromSource = /\b[0-9a-f]{40}\b/i.exec(source)?.[0];
  return fromSource ?? foo;
}

/**
 * 从 FotMob `_app-<hash>.js` bundle 源码里提取签名常量；形状不符返回 null。
 *
 * 线上 minified 片段：
 * `n={url:e,code:t.getTime(),foo:"production:...",buildTime:"1796135052330"},
 *  o=u(`${JSON.stringify(n)}<64位salt>`)`
 */
export function parseXmasConstants(source: string): XmasConstants | null {
  if (typeof source !== "string" || source.length === 0) return null;
  const foo = /foo\s*:\s*"([^"]+)"/.exec(source)?.[1];
  const buildTime = /buildTime\s*:\s*"(\d+)"/.exec(source)?.[1];
  if (!foo || !buildTime) return null;
  const salt =
    /JSON\.stringify\([A-Za-z0-9_$]+\)\}([0-9a-f]{64})/.exec(source)?.[1] ??
    // 兜底：bundle 里第一个 64 位 hex（salt 是其中唯一一个）。
    /[0-9a-f]{64}/.exec(source)?.[0];
  if (!salt) return null;
  return { foo, buildTime, salt, version: deriveVersion(foo, source) };
}

/* -------------------------------------------------------------------- 签名 */

/**
 * 生成 x-mas 头：btoa(JSON.stringify({ body, signature }))。
 * `codeMs` 由调用方传入（通常是 `Date.now() + skewMs`），方便测试确定性断言。
 */
export function xmasToken(
  url: string,
  codeMs: number,
  c: XmasConstants = state.constants,
): string {
  const constants = c ?? state.constants;
  const body = {
    url,
    code: codeMs,
    foo: constants.foo,
    buildTime: constants.buildTime,
  };
  const signature = md5Upper(JSON.stringify(body) + constants.salt);
  return base64Encode(JSON.stringify({ body, signature }));
}

/** pub.fotmob.com 的 fotmob-client：md5(UTC 当天 yyyyMMdd + "nnarbfotmob") 大写。 */
export function fotmobClientToken(now: Date = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  return md5Upper(`${yyyy}${mm}${dd}nnarbfotmob`);
}

/**
 * 按目标 host 返回要注入的签名头（**绝不抛错**，异常返回 `{}` 并告警一次）：
 * - `pub.fotmob.com` → `{ "fotmob-client": … }`
 * - 其它 `*.fotmob.com`（含 www）→ `{ "x-mas": … }`
 * - `FM_XMAS=0` / 非 fotmob host → `{}`
 *
 * 冷启动直接用 DEFAULT 常量，不为了签名而每次启动出网。
 */
export async function signedHeaders(url: string): Promise<Record<string, string>> {
  try {
    if (!xmasEnabled()) return {};
    const host = new URL(url).hostname.toLowerCase();
    if (host === "pub.fotmob.com") {
      return { "fotmob-client": fotmobClientToken() };
    }
    if (host === "fotmob.com" || host.endsWith(".fotmob.com")) {
      return { "x-mas": xmasToken(url, Date.now() + state.skewMs) };
    }
    return {};
  } catch (err) {
    warnOnce("signedHeaders", err);
    return {};
  }
}

/* ------------------------------------------------------- 常量懒刷新（自愈） */

async function fetchText(
  url: string,
  accept: string,
  signal?: AbortSignal,
): Promise<string> {
  const timeout = AbortSignal.timeout(EXTRACT_TIMEOUT_MS);
  const res = await fetch(url, {
    headers: {
      "User-Agent": XMAS_UA,
      Accept: accept,
      "Accept-Language": "en-US,en;q=0.9",
      Referer: FM_PAGE_URL,
    },
    // 提取阶段的两次网络请求共享调用方的总预算（fm 的 9s signal），
    // 避免「首页 9s + bundle 9s」串行超出调用方超时。
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

/**
 * 首页 HTML → 当前部署的 `_app-<hash>.js` → 从 bundle 源码解析常量。
 * 任何一步失败都 throw，由调用方吞掉并回退当前常量。
 */
async function extractConstants(signal?: AbortSignal): Promise<XmasConstants> {
  const html = await fetchText(
    FM_PAGE_URL,
    "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    signal,
  );
  const chunk = APP_CHUNK_RE.exec(html)?.[0];
  if (!chunk) throw new Error("_app chunk not found on fotmob home");
  const chunkUrl = /^https?:\/\//.test(chunk) ? chunk : `https://www.fotmob.com${chunk}`;
  const bundle = await fetchText(
    chunkUrl,
    "text/javascript,application/javascript,*/*;q=0.8",
    signal,
  );
  const parsed = parseXmasConstants(bundle);
  if (!parsed) throw new Error("x-mas constants not found in _app bundle");
  return parsed;
}

async function extractAndCommit(gen: number, signal?: AbortSignal): Promise<XmasConstants> {
  try {
    const next = await extractConstants(signal);
    if (gen === generation) state.constants = next;
    return state.constants;
  } catch (err) {
    // 提取失败不降级已有常量：冷启动时就是 DEFAULT，运行中保留上一次好值。
    warnOnce("refresh constants", err);
    return state.constants;
  }
}

/**
 * 强制刷新常量：进程内单飞 + 30s 节流，**永不 reject**（失败返回当前常量）。
 * 节流窗口内直接返回当前常量，由调用方用旧签名重试一次。
 */
function forceRefresh(signal?: AbortSignal): Promise<XmasConstants> {
  if (!xmasEnabled()) return Promise.resolve(state.constants);
  if (loading) return loading;
  const now = Date.now();
  if (now - state.lastRefreshAt < REFRESH_MIN_INTERVAL_MS) {
    return Promise.resolve(state.constants);
  }
  state.lastRefreshAt = now;
  const pending = extractAndCommit(generation, signal);
  loading = pending;
  const clear = () => {
    if (loading === pending) loading = null;
  };
  pending.then(clear, clear);
  return pending;
}

/**
 * 上游 401 自愈入口：
 * - `code-expired`：用响应 `date` 头校正时钟（`Date.parse(date) - Date.now()`，
 *   截断到 ±1h），返回 true 让调用方重试；
 * - `bad-signature` / `build-too-old`：懒刷新常量（受 30s 节流），返回 true；
 * - 其它（如 `missing`）/ 空：false。
 */
export async function handleXmasRejected(
  rejected: string | null,
  res: Response,
  opts: { signal?: AbortSignal } = {},
): Promise<boolean> {
  try {
    if (!rejected || !xmasEnabled()) return false;
    const reason = rejected.toLowerCase();
    if (reason.includes("code-expired")) {
      const dateHeader = res.headers.get("date");
      if (dateHeader) {
        const upstreamMs = Date.parse(dateHeader);
        if (Number.isFinite(upstreamMs)) {
          const rawSkew = upstreamMs - Date.now();
          state.skewMs = Math.max(-MAX_SKEW_MS, Math.min(MAX_SKEW_MS, rawSkew));
        }
      }
      return true;
    }
    if (reason.includes("bad-signature") || reason.includes("build-too-old")) {
      await forceRefresh(opts.signal);
      return true;
    }
    return false;
  } catch (err) {
    warnOnce("handleXmasRejected", err);
    return false;
  }
}

/* ---------------------------------------------------------- 带签名的 fetch */

/* ------------------------------------------- 底层 fetch（绕开 Next Data Cache） */

type FetchWithInternals = typeof fetch & { _nextOriginalFetch?: typeof fetch };

/**
 * Next 在 server 启动时会把 `globalThis.fetch` 换成 patched fetch，并把**原始 fetch**
 * 挂在 `patched._nextOriginalFetch` 上。签名请求必须走原始 fetch：
 *
 * Next 16 的 Data Cache key 由 `generateCacheKey(url, init)` 计算，其中 `init.headers`
 * 全量参与哈希（node_modules/next/dist/server/lib/incremental-cache/index.js 里
 * `cacheString = JSON.stringify([..., headers, ...])`）。`x-mas` 的 code 是毫秒时间戳，
 * 每个请求的 key 都不同 → Data Cache 永不命中，且每次 miss 都会在
 * `.next/cache/fetch-cache/` 新写一个永不过期的文件（无界增长）。
 *
 * 走原始 fetch 后：签名请求不再参与 Data Cache（也**不会**像 `cache:"no-store"`
 * 那样在 ISR 页渲染时触发 static→dynamic，即 Round 38 事故的根因），缓存职责仍由
 * route 的 25s 单飞微缓存、lib/entityData 的 fmCached/SWR、页面 ISR 与磁盘快照承担。
 */
function signedFetch(): typeof fetch {
  const g = globalThis.fetch as FetchWithInternals;
  return typeof g._nextOriginalFetch === "function" ? g._nextOriginalFetch : globalThis.fetch;
}

function withSignature(
  headers: HeadersInit | undefined,
  signature: Record<string, string>,
): Headers {
  const merged = new Headers(headers);
  for (const [name, value] of Object.entries(signature)) {
    merged.set(name, value);
  }
  return merged;
}

/**
 * 带签名请求 + 401 自愈（最多重试 1 次，不递归）：
 * 1. 首次 fetch 注入 `signedHeaders(url)`；
 * 2. 仅当 `status === 401` 且 `x-mas-rejected` 非空时调用 `handleXmasRejected`；
 * 3. 返回 true（已校正时钟/刷新常量）才用新签名重试一次，否则原样返回首个响应。
 *
 * 不读取首个响应 body；`init` 的 `next` / `cache` / `signal` 等字段原样保留。
 */
export async function fetchWithXmas(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  // 必须走原始 fetch（见 signedFetch 注释）：签名头不能参与 Next Data Cache key。
  const raw = signedFetch();
  const res = await raw(url, {
    ...init,
    headers: withSignature(init.headers, await signedHeaders(url)),
  });
  if (res.status !== 401) return res;
  const rejected = res.headers.get("x-mas-rejected");
  if (!rejected) return res;
  const shouldRetry = await handleXmasRejected(rejected, res, {
    signal: init.signal ?? undefined,
  });
  if (!shouldRetry) return res;
  return raw(url, {
    ...init,
    headers: withSignature(init.headers, await signedHeaders(url)),
  });
}

/* -------------------------------------------------------------------- 测试钩子 */

/** 重置单飞缓存、常量、节流与 skew（仅测试用）。 */
export function resetXmasCache(): void {
  generation += 1;
  state = {
    constants: DEFAULT_XMAS_CONSTANTS,
    skewMs: 0,
    lastRefreshAt: 0,
  };
  loading = null;
  warned = false;
}

/** 只读快照：供测试断言常量 / 时钟偏移 / 节流时间 / 开关状态。 */
export function getXmasState(): {
  constants: XmasConstants;
  skewMs: number;
  lastRefreshAt: number;
  enabled: boolean;
} {
  return {
    constants: { ...state.constants },
    skewMs: state.skewMs,
    lastRefreshAt: state.lastRefreshAt,
    enabled: xmasEnabled(),
  };
}
