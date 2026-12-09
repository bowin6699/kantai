#!/usr/bin/env node
/**
 * Round 46：hoofoot 集锦流「浏览器解析器」。
 *
 * 背景：hoofoot 2026-12-02 改版后详情页的 data-token 变成 r2s:<seal> 密封 token，
 * 真实 videoId 只能由浏览器内 hf-enc.js 过 Cloudflare Turnstile 后调
 * /api/resolve 换取。本脚本在服务器（阿里云）用 headless Chromium 逐页解析，
 * 写入 match_highlight_streams（复用现有 30 天缓存 + Worker + 播放器，前端不改）。
 *
 * 用法：
 *   node scripts/resolve-highlight-streams.mjs [--limit 6] [--stale-hours 6]
 *     [--db .data/onefootball.db] [--dry-run] [--force] [--timeout-sec 75]
 *     [--page-url URL | --match-id ID]   # 定向修复单个页（忽略候选/状态退避）
 *     [--no-cache-only]                 # 只处理「尚无流缓存」的页面（追平 backlog）
 *
 * 输出：stdout 一行 JSON 汇总；stderr 诊断。退出码 0=跑完（含单页失败），2=前置条件失败。
 *
 * 只依赖 Node 内置模块（node:sqlite / node:child_process / node:fs / 全局 WebSocket），
 * 生产用 /usr/local/node24/bin/node 直接运行；不新增 npm 依赖，不 import 仓库 TS。
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");

export const DEFAULT_LIMIT = 6;
export const DEFAULT_STALE_HOURS = 6;
export const DEFAULT_TIMEOUT_SEC = 75;
export const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const HOOFOOT_PAGE_PREFIX = "https://hoofoot.net/full-matches/";
export const WORKER_PROBE_ORIGIN = "https://kantai.bwin369.fun";
export const WORKER_PROBE_REFERER = "https://kantai.bwin369.fun/";
export const LOCK_PATH = join(PROJECT_ROOT, ".data", "hl-resolver.lock");
export const STATE_PATH = join(PROJECT_ROOT, ".data", "hl-resolver-state.json");
export const STATE_MAX_ENTRIES = 500;
export const NO_VIDEO_BACKOFF_MS = 12 * 60 * 60 * 1000;
export const CHROME_CANDIDATES = [
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "chromium-browser",
  "google-chrome",
];
const LOCALIZED_LABEL_RE = /\b(?:ES|FR|DE|IT|PT)\b/;

/* ------------------------------------------------------------------ *
 * 纯函数（可单测，不碰 IO）
 * ------------------------------------------------------------------ */

/** 解析 dotenv 风格文本；只取 KEY=VALUE，忽略注释/空行，去掉成对引号。 */
export function parseEnvFile(text) {
  const out = {};
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** 读 Worker 代理基址：去空白与结尾斜杠；空串返回 null。 */
export function readProxyBase(env) {
  const raw = env?.NEXT_PUBLIC_HL_PROXY_BASE ?? "";
  const trimmed = String(raw).trim().replace(/\/+$/, "");
  return trimmed || null;
}

/** 从 .env.local 文本取代理基址（单测辅助）。 */
export function proxyBaseFromEnvText(text) {
  return readProxyBase(parseEnvFile(text));
}

/** 拼 Worker master 播放列表地址。 */
export function buildMasterUrl(proxyBase, videoId) {
  return `${String(proxyBase).replace(/\/+$/, "")}/videos/${String(videoId)}/master.m3u8`;
}

/** 按钮文案清洗（与 lib/sources/hoofootStream.ts 的 cleanLabel 同规则）。 */
export function cleanLabel(raw, index) {
  const text = String(raw ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
  return text || `v${index + 1}`;
}

/** 英文完整集锦优先级：EXT=4, S-EXT=3, 其它英文 EXT=2, 本地化 EXT=1, 其它=0。 */
export function variantRank(label) {
  if (label === "EXT") return 4;
  if (label === "S-EXT") return 3;
  if (label.includes("EXT") && !LOCALIZED_LABEL_RE.test(label)) return 2;
  if (label.includes("EXT")) return 1;
  return 0;
}

/** 把 preferred 排到最前，其余保持 DOM 顺序。 */
export function orderVariants(variants, preferred) {
  if (!preferred) return variants;
  return [
    preferred,
    ...variants.filter((variant) => variant.videoId !== preferred.videoId),
  ];
}

/** 按优先级稳定排序（同 rank 保持原顺序）。 */
export function rankVariants(variants) {
  return variants
    .map((variant, index) => ({
      variant,
      index,
      rank: variantRank(variant.label),
    }))
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .map((entry) => entry.variant);
}

/** 首选版本：优先级最高、同优先级取 DOM 靠前者。 */
export function pickPreferred(variants) {
  return rankVariants(variants)[0] ?? variants[0];
}

/** 从详情页 HTML 提取 [data-token] 列表（保留原顺序与文案；支持 r2s:/us:/r2:）。 */
export function parseTokenSlots(html) {
  const slots = [];
  const re = /data-token="([^"]+)"[^>]*>([^<]*)</g;
  let match = re.exec(String(html ?? ""));
  while (match) {
    const token = match[1].trim();
    if (token) slots.push({ token, label: match[2] ?? "" });
    match = re.exec(String(html ?? ""));
  }
  return slots;
}

/** 把 token 分类成 r（r2s:/r2: 密封串）与 u（us:）两组，保留原前缀。 */
export function classifyTokens(slots) {
  const r = [];
  const u = [];
  for (const slot of slots) {
    if (slot.token.startsWith("r2s:") || slot.token.startsWith("r2:")) {
      r.push(slot);
    } else if (slot.token.startsWith("us:")) {
      u.push(slot);
    }
  }
  return { r, u };
}

/** 拼 /api/resolve 查询路径；stripPrefix=true 时去掉 r2s:/us: 前缀（兼容兜底）。 */
export function buildResolvePath(rTokens, uTokens, stripPrefix = false) {
  const norm = (list) =>
    (list ?? [])
      .map((token) => {
        const text = typeof token === "string" ? token : String(token?.token ?? "");
        if (!stripPrefix) return text;
        return text.replace(/^(?:r2s|r2|us):/, "");
      })
      .filter(Boolean)
      .join(",");
  const r = norm(rTokens);
  const u = norm(uTokens);
  const params = new URLSearchParams();
  if (r) params.set("r", r);
  if (u) params.set("u", u);
  return `/api/resolve?${params.toString()}`;
}

/** 解析 /api/resolve 响应（对象或字符串）；返回 {ids, urls}，非法返回 null。 */
export function parseResolvePayload(raw) {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const ids = Array.isArray(value.ids)
    ? value.ids.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const urls = Array.isArray(value.urls)
    ? value.urls.map((item) => String(item).trim()).filter(Boolean)
    : [];
  return { ids, urls };
}

/** videoId 形状白名单：hoofoot 侧是 12 位 [a-z0-9]，宽松到 6–24 位避免误杀。 */
export function isVideoId(value) {
  return /^[a-z0-9]{6,24}$/.test(String(value ?? ""));
}

/** 探活结果分类：200/206 → ok；404/410 → dead；其它（网络错/5xx/超时）→ unknown。 */
export function classifyProbeStatus(status) {
  if (status === 200 || status === 206) return "ok";
  if (status === 404 || status === 410) return "dead";
  return "unknown";
}

/** 解析 CLI 参数；非法数值回退默认值。 */
export function parseCliArgs(argv) {
  const args = {
    limit: DEFAULT_LIMIT,
    staleHours: DEFAULT_STALE_HOURS,
    db: null,
    dryRun: false,
    force: false,
    timeoutSec: DEFAULT_TIMEOUT_SEC,
    pageUrl: null,
    matchId: null,
    noCacheOnly: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    const next = argv[i + 1];
    if (item === "--limit" && next) {
      const n = Number.parseInt(next, 10);
      if (Number.isFinite(n) && n > 0) args.limit = Math.min(n, 50);
      i += 1;
    } else if (item === "--stale-hours" && next) {
      const n = Number.parseFloat(next);
      if (Number.isFinite(n) && n >= 0) args.staleHours = n;
      i += 1;
    } else if (item === "--db" && next) {
      args.db = next;
      i += 1;
    } else if (item === "--timeout-sec" && next) {
      const n = Number.parseInt(next, 10);
      if (Number.isFinite(n) && n >= 20) args.timeoutSec = Math.min(n, 300);
      i += 1;
    } else if (item === "--page-url" && next) {
      args.pageUrl = next;
      i += 1;
    } else if (item === "--match-id" && next) {
      args.matchId = next;
      i += 1;
    } else if (item === "--dry-run") {
      args.dryRun = true;
    } else if (item === "--force") {
      args.force = true;
    } else if (item === "--no-cache-only") {
      args.noCacheOnly = true;
    }
  }
  return args;
}

/** 日志里的 URL 脱敏：只保留 origin + 路径（去掉 query/hash）。 */
export function redactUrl(url) {
  try {
    const parsed = new URL(String(url));
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return String(url).slice(0, 120);
  }
}

/**
 * 候选规划（纯逻辑）：
 *  - 有缓存且 stale 的行优先占一半槽位（用户可见的坏缓存不能饿死）；
 *  - 其余槽位给「无缓存 + 近期 + 终态」的比赛页；
 *  - 近 backoff 内已确认 no_video 的页跳过（force/定向除外）；
 *  - 行需含 pageUrl / matchId / cachedVideoId / cachedUpdatedAt / matchStatus / fetchedAt。
 */
export function planCandidates(rows, options = {}) {
  const now = options.now ?? Date.now();
  const staleMs = (options.staleHours ?? DEFAULT_STALE_HOURS) * 3600_000;
  const force = Boolean(options.force);
  const limit = options.limit ?? DEFAULT_LIMIT;
  const state = options.state ?? {};
  const targeted = Boolean(options.targeted);
  const half = Math.max(1, Math.ceil(limit / 2));
  const staleCached = [];
  const noCache = [];
  const extraCached = [];
  let fresh = 0;
  let backedOff = 0;

  for (const row of rows) {
    if (!row?.pageUrl) continue;
    const cachedAt = Number(row.cachedUpdatedAt ?? 0);
    const stale = !row.cachedVideoId || force || now - cachedAt >= staleMs || now - cachedAt < 0;
    if (row.cachedVideoId && !stale) {
      fresh += 1;
      continue;
    }
    if (!targeted && !force) {
      const entry = state[row.pageUrl];
      if (entry && entry.result === "no_video_button" && now - Number(entry.lastAttempt) < NO_VIDEO_BACKOFF_MS) {
        backedOff += 1;
        continue;
      }
    }
    if (row.cachedVideoId) {
      if (staleCached.length < half) staleCached.push(row);
      else extraCached.push(row);
    } else if (targeted || (row.matchStatus && ["FT", "AET", "Pen", "AW"].includes(row.matchStatus))) {
      // 定向 --page-url / --match-id 不依赖 matches 状态（合成行没有 matchStatus）。
      noCache.push(row);
    }
  }

  const plan = [...staleCached];
  for (const row of noCache) {
    if (plan.length >= limit) break;
    plan.push(row);
  }
  for (const row of extraCached) {
    if (plan.length >= limit) break;
    plan.push(row);
  }
  return { rows: plan, fresh, backedOff };
}

/* ------------------------------------------------------------------ *
 * 环境 / 状态文件 / 浏览器 / CDP
 * ------------------------------------------------------------------ */

function loadEnv() {
  const env = { ...process.env };
  const envPath = join(PROJECT_ROOT, ".env.local");
  if (existsSync(envPath)) {
    const parsed = parseEnvFile(readFileSync(envPath, "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (!(key in env) || env[key] === "") env[key] = value;
    }
  }
  return env;
}

function loadState() {
  try {
    if (!existsSync(STATE_PATH)) return {};
    const parsed = JSON.parse(readFileSync(STATE_PATH, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveState(state, log) {
  try {
    const entries = Object.entries(state).sort(
      (a, b) => Number(b[1]?.lastAttempt ?? 0) - Number(a[1]?.lastAttempt ?? 0),
    );
    const trimmed = Object.fromEntries(entries.slice(0, STATE_MAX_ENTRIES));
    mkdirSync(dirname(STATE_PATH), { recursive: true });
    writeFileSync(STATE_PATH, `${JSON.stringify(trimmed, null, 1)}\n`);
  } catch (error) {
    log(`[resolver] 状态文件写入失败: ${error.message}`);
  }
}

function findChrome(env) {
  const explicit = env.HL_RESOLVER_CHROME;
  if (explicit && existsSync(explicit)) return explicit;
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate.includes("/")) {
      if (existsSync(candidate)) return candidate;
    } else {
      const probe = spawnSync("which", [candidate], { encoding: "utf8" });
      if (probe.status === 0) return probe.stdout.trim();
    }
  }
  return null;
}

/** 读浏览器版本 → 生成与该内核一致的 UA（UA 内核大版本不一致会被 Turnstile 拒绝 600010）。 */
function buildUserAgent(chromePath) {
  const versionOut = spawnSync(chromePath, ["--version"], { encoding: "utf8" });
  const text = `${versionOut.stdout ?? ""} ${versionOut.stderr ?? ""}`;
  const match = text.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)/);
  const major = match ? match[1] : "133";
  return {
    major,
    ua: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
  };
}

class CdpConnection {
  constructor(wsUrl, log) {
    this.wsUrl = wsUrl;
    this.log = log;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.eventWaiters = new Map();
    this.closed = false;
  }

  async open() {
    const WS = globalThis.WebSocket;
    if (!WS) throw new Error("global WebSocket 不可用（需要 Node ≥ 22）");
    this.ws = new WS(this.wsUrl);
    await new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => rejectPromise(new Error("CDP 连接超时")), 15_000);
      this.ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolvePromise();
      });
      this.ws.addEventListener("error", (event) => {
        clearTimeout(timer);
        rejectPromise(new Error(`CDP 连接失败: ${event?.message ?? "unknown"}`));
      });
    });
    this.ws.addEventListener("message", (event) => this.handleMessage(event.data));
    this.ws.addEventListener("close", () => {
      this.closed = true;
      for (const [id, entry] of this.pending) {
        entry.reject(new Error("CDP 连接已断开"));
        this.pending.delete(id);
      }
    });
    return this;
  }

  handleMessage(data) {
    let message;
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    if (message.id && this.pending.has(message.id)) {
      const entry = this.pending.get(message.id);
      this.pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error(message.error.message));
      else entry.resolve(message.result);
      return;
    }
    if (message.method) {
      const waiters = this.eventWaiters.get(message.method);
      if (waiters) {
        for (const waiter of waiters.splice(0)) waiter(message.params, message.sessionId);
      }
    }
  }

  send(method, params = {}, sessionId, timeoutMs = 15_000) {
    if (this.closed) return Promise.reject(new Error("CDP 连接已断开"));
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(new Error(`CDP ${method} 超时`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolvePromise(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          rejectPromise(error);
        },
        timer,
      });
      try {
        this.ws.send(JSON.stringify(payload));
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        rejectPromise(error);
      }
    });
  }

  waitEvent(method, timeoutMs = 30_000, sessionId) {
    return new Promise((resolvePromise, rejectPromise) => {
      const waiter = (params, eventSessionId) => {
        if (sessionId && eventSessionId && eventSessionId !== sessionId) return;
        clearTimeout(timer);
        resolvePromise(params);
      };
      const timer = setTimeout(() => {
        const list = this.eventWaiters.get(method) ?? [];
        const index = list.indexOf(waiter);
        if (index >= 0) list.splice(index, 1);
        rejectPromise(new Error(`等待事件 ${method} 超时`));
      }, timeoutMs);
      const list = this.eventWaiters.get(method) ?? [];
      list.push(waiter);
      this.eventWaiters.set(method, list);
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      /* noop */
    }
  }
}

async function launchBrowser(chromePath, userAgent, headful, log) {
  const userDataDir = mkdtempSync(join(tmpdir(), "hl-resolver-"));
  const args = [
    headful ? "--headless" : "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--disable-blink-features=AutomationControlled",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--no-first-run",
    "--no-default-browser-check",
    "--mute-audio",
    "--lang=zh-CN",
    "--window-size=1280,900",
    `--user-data-dir=${userDataDir}`,
    `--user-agent=${userAgent}`,
    "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=0",
    "about:blank",
  ];
  const proc = spawn(chromePath, args, { stdio: ["ignore", "pipe", "pipe"] });
  const wsUrl = await new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(
      () => rejectPromise(new Error("Chromium 启动超时（未拿到 DevTools 地址）")),
      20_000,
    );
    let buffer = "";
    const onData = (chunk) => {
      buffer += chunk.toString();
      const match = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolvePromise(match[1]);
      }
    };
    proc.stderr.on("data", onData);
    proc.stdout.on("data", onData);
    proc.once("exit", (code) => {
      clearTimeout(timer);
      rejectPromise(new Error(`Chromium 提前退出 code=${code}`));
    });
  });
  log?.(`[resolver] chromium started pid=${proc.pid}`);
  return { proc, wsUrl, userDataDir, cdp: null };
}

async function killBrowser(browser) {
  try {
    browser?.cdp?.close();
  } catch {
    /* noop */
  }
  try {
    browser?.proc?.kill("SIGKILL");
  } catch {
    /* noop */
  }
  try {
    if (browser?.userDataDir) rmSync(browser.userDataDir, { recursive: true, force: true });
  } catch {
    /* noop */
  }
}

async function ensureCdp(browser, log) {
  if (browser.cdp && !browser.cdp.closed) {
    try {
      await browser.cdp.send("Browser.getVersion", {}, undefined, 5000);
      return browser.cdp;
    } catch {
      log?.("[resolver] CDP 健康检查失败，准备重启浏览器");
    }
  }
  const cdp = await new CdpConnection(browser.wsUrl, log).open();
  browser.cdp = cdp;
  return cdp;
}

/**
 * 解析单页：总预算从 navigate 起算（含 load/挑战/resolve/probe），
 * capture 到 videoIds 后探活 Worker master 并返回 variants。
 */
/* 旧版 hoofoot（HFEnc 仍存在时）的兜底：等 checkInfo().ok 后 checkedGet('/api/resolve')。 */
async function legacyResolve(cdp, sessionId, remaining, startedAt) {
  if (typeof remaining !== "function") return null;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const result = await cdp.send(
      "Runtime.evaluate",
      {
        expression: `(async () => {
          try {
            if (typeof HFEnc === 'undefined' || !HFEnc.checkInfo) return { ready: false };
            const info = HFEnc.checkInfo();
            if (!info || !info.ok) return { ready: false };
            const tokens = [...document.querySelectorAll('[data-token]')]
              .map((el) => el.getAttribute('data-token') || '')
              .filter(Boolean);
            const r = tokens.filter((t) => t.startsWith('r2s:') || t.startsWith('r2:')).map((t) => t.replace(/^(?:r2s|r2|us):/, ''));
            const u = tokens.filter((t) => t.startsWith('us:')).map((t) => t.replace(/^(?:r2s|r2|us):/, ''));
            const params = new URLSearchParams();
            if (r.length) params.set('r', r.join(','));
            if (u.length) params.set('u', u.join(','));
            const raw = await HFEnc.checkedGet('/api/resolve?' + params.toString());
            return { ready: true, raw: typeof raw === 'string' ? raw : JSON.stringify(raw) };
          } catch (error) {
            return { ready: false };
          }
        })()`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId,
      20_000,
    );
    const value = result?.result?.value ?? {};
    if (value.ready) return parseResolvePayload(value.raw);
    await sleep(1200);
  }
  return null;
}

async function resolvePage(cdp, pageUrl, options) {
  const { proxyBase, timeoutMs, log } = options;
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  const remaining = () => Math.max(0, deadline - Date.now());

  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const targetId = target.targetId;
  const attached = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const sessionId = attached.sessionId;
  const cleanup = async () => {
    try {
      await cdp.send("Target.closeTarget", { targetId }, undefined, 5000);
    } catch {
      /* noop */
    }
  };

  try {
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    // 先注册事件再 navigate，避免丢事件白等。
    const loadPromise = cdp
      .waitEvent("Page.loadEventFired", Math.min(30_000, remaining()), sessionId)
      .catch(() => null);
    // 首次导航偶发冷启动超时：最多重试一次，仍受总预算约束。
    try {
      await cdp.send("Page.navigate", { url: pageUrl }, sessionId, 30_000);
    } catch (error) {
      if (!/超时|timeout/i.test(String(error?.message ?? "")) || remaining() < 25_000) throw error;
      log(`[resolver] ${redactUrl(pageUrl)} 首次导航超时，重试一次`);
      await cdp.send("Page.navigate", { url: pageUrl }, sessionId, 30_000);
    }
    await loadPromise;

    let slots = [];
    let challengeSeen = false;
    let pageLoaded = false;
    // 1) 等页面/Cloudflare 挑战结束：直到能读到 data-token 或超时
    while (remaining() > 0) {
      const result = await cdp.send(
        "Runtime.evaluate",
        {
          expression: `(() => {
            const slots = [...document.querySelectorAll('[data-token]')].map((el) => ({
              token: el.getAttribute('data-token') || '',
              label: (el.textContent || '').trim(),
            })).filter((item) => item.token);
            const title = document.title || '';
            const body = document.body ? (document.body.innerText || '').slice(0, 120) : '';
            const challenge = /Just a moment|请稍候|正在进行安全验证|安全验证/i.test(title + ' ' + body) ||
              !!document.querySelector('#challenge-form, iframe[src*="challenges.cloudflare.com"]');
            return { title, slots, challenge, ready: document.readyState === 'complete' };
          })()`,
          returnByValue: true,
        },
        sessionId,
        10_000,
      );
      const value = result?.result?.value ?? {};
      slots = Array.isArray(value.slots) ? value.slots : [];
      challengeSeen = Boolean(value.challenge);
      pageLoaded = Boolean(value.ready);
      if (slots.length > 0) break;
      if (!value.challenge && pageLoaded && Date.now() - startedAt > 6_000) {
        // 页面已完整加载且无挑战、仍无按钮 → 该页确实没有集锦（旧比赛/视频被撤）
        return { ok: false, reason: "no_video_button" };
      }
      await sleep(Math.min(1500, remaining()));
    }
    if (slots.length === 0) {
      return {
        ok: false,
        reason: challengeSeen ? "challenge_timeout" : "no_video_button",
      };
    }

    // 2) 点首个 token；2026-12-07 起站点改为 click → GET /api/resolve?r=… → POST /api/vl，
    //    不再暴露 HFEnc（旧版第三步会一直 etc 到 turnstile_timeout）。先抓 resolve 响应。
    await cdp.send("Network.enable", {}, sessionId, 10_000);
    const waitResolveBody = async () => {
      while (remaining() > 0) {
        let event;
        try {
          event = await cdp.waitEvent(
            "Network.responseReceived",
            Math.min(20_000, remaining()),
            sessionId,
          );
        } catch {
          if (remaining() <= 0) return null;
          continue;
        }
        const url = event?.response?.url ?? "";
        if (!url.includes("/api/resolve")) continue;
        try {
          const body = await cdp.send(
            "Network.getResponseBody",
            { requestId: event.requestId },
            sessionId,
            8_000,
          );
          const raw = body?.body ?? "";
          const text = body?.base64Encoded
            ? Buffer.from(raw, "base64").toString("utf8")
            : raw;
          const parsed = parseResolvePayload(text);
          if (parsed) return parsed;
        } catch {
          /* 响应体可能已释放：继续等下一次 resolve */
        }
      }
      return null;
    };
    const resolveBodyPromise = waitResolveBody();
    await cdp.send(
      "Runtime.evaluate",
      {
        expression: `(() => {
          const el = document.querySelector('[data-token]');
          try { el && el.click(); } catch (error) {}
          return true;
        })()`,
        returnByValue: true,
      },
      sessionId,
      10_000,
    );
    let payload = await resolveBodyPromise;
    let ids = (payload?.ids ?? []).filter((id) => isVideoId(id));
    if (ids.length === 0) {
      // 旧版（HFEnc 存在时）兜底：等 checkInfo 再 checkedGet
      payload = await legacyResolve(cdp, sessionId, remaining, startedAt);
      ids = (payload?.ids ?? []).filter((id) => isVideoId(id));
    }

    if (ids.length === 0) {
      log(`[resolver] ${redactUrl(pageUrl)} /api/resolve 无有效 videoId`);
      return { ok: false, reason: "no_ids" };
    }

    // 5) 探活 Worker master（每个最多 5s，且受总预算约束）；明确 404/410 才丢弃
    const variants = [];
    for (let index = 0; index < ids.length; index += 1) {
      const videoId = ids[index];
      const label = cleanLabel(slots[index]?.label, index);
      const masterUrl = buildMasterUrl(proxyBase, videoId);
      const probeBudget = Math.min(5000, remaining());
      let status = "unknown";
      if (probeBudget <= 0) break;
      try {
        const response = await fetch(masterUrl, {
          method: "GET",
          headers: {
            Range: "bytes=0-0",
            Origin: WORKER_PROBE_ORIGIN,
            Referer: WORKER_PROBE_REFERER,
          },
          signal: AbortSignal.timeout(probeBudget),
        });
        status = classifyProbeStatus(response.status);
        try {
          await response.body?.cancel?.();
        } catch {
          /* noop */
        }
      } catch {
        status = "unknown";
      }
      if (status === "dead") {
        log(`[resolver] videoId=${videoId} worker 返回 dead，跳过`);
        continue;
      }
      variants.push({ label, videoId, masterUrl });
    }
    if (variants.length === 0) return { ok: false, reason: "no_playable_variant" };
    const preferred = pickPreferred(variants);
    return { ok: true, variants: orderVariants(variants, preferred), preferred };
  } finally {
    await cleanup();
  }
}

/* ------------------------------------------------------------------ *
 * 数据库
 * ------------------------------------------------------------------ */

const SQL_CREATE_TABLES = {
  match_highlight_streams: `CREATE TABLE IF NOT EXISTS match_highlight_streams (
    page_url   TEXT    PRIMARY KEY,
    video_id   TEXT    NOT NULL,
    variants   TEXT    NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
};

function openDatabase(dbPath, log) {
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA busy_timeout = 8000");
  const names = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((row) => row.name),
  );
  if (!names.has("match_highlights")) {
    throw new Error(`数据库缺少 match_highlights 表（${dbPath}）`);
  }
  if (!names.has("match_highlight_streams")) {
    log?.("[resolver] match_highlight_streams 不存在，按 lib/db.ts 同 DDL 创建");
    db.exec(SQL_CREATE_TABLES.match_highlight_streams);
  }
  return db;
}

const SQL_CANDIDATE_SELECT = `
  SELECT h.match_id AS matchId,
         json_extract(h.payload, '$.pageUrl') AS pageUrl,
         s.video_id AS cachedVideoId,
         s.updated_at AS cachedUpdatedAt,
         m.status AS matchStatus,
         m.utc_time AS utcTime,
         h.fetched_at AS fetchedAt
  FROM match_highlights h
  JOIN matches m ON CAST(h.match_id AS INTEGER) = m.id
  LEFT JOIN match_highlight_streams s
    ON s.page_url = json_extract(h.payload, '$.pageUrl')
  WHERE json_valid(h.payload)
    AND json_extract(h.payload, '$.matched') = 1
    AND json_extract(h.payload, '$.pageUrl') LIKE '${HOOFOOT_PAGE_PREFIX}%'`;

function listStaleCachedRows(db, limit) {
  return db
    .prepare(
      `${SQL_CANDIDATE_SELECT}
        AND s.page_url IS NOT NULL
        ORDER BY s.updated_at ASC
        LIMIT ?`,
    )
    .all(Math.max(limit, 16));
}

function listNoCacheRows(db, limit, sinceIso) {
  return db
    .prepare(
      `${SQL_CANDIDATE_SELECT}
        AND s.page_url IS NULL
        AND m.utc_time >= ?
        AND m.status IN ('FT','AET','Pen','AW')
        ORDER BY h.fetched_at DESC
        LIMIT ?`,
    )
    .all(sinceIso, Math.max(limit, 16));
}

function findRowByPageUrl(db, pageUrl) {
  return db
    .prepare(`${SQL_CANDIDATE_SELECT} AND json_extract(h.payload, '$.pageUrl') = ? LIMIT 1`)
    .get(pageUrl);
}

function findRowByMatchId(db, matchId) {
  return db
    .prepare(
      `${SQL_CANDIDATE_SELECT} AND h.match_id = ? AND json_extract(h.payload, '$.pageUrl') IS NOT NULL LIMIT 1`,
    )
    .get(String(matchId));
}

function upsertStreamRow(db, pageUrl, preferred, variants) {
  db.prepare(
    `INSERT INTO match_highlight_streams (page_url, video_id, variants, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(page_url) DO UPDATE SET
       video_id   = excluded.video_id,
       variants   = excluded.variants,
       updated_at = excluded.updated_at`,
  ).run(pageUrl, preferred.videoId, JSON.stringify(variants), Date.now());
}

/** 上游已无视频可解析：清掉死缓存并隐藏集锦卡（matched=0），避免「有播放按钮但永远播不出来」。 */
function clearUnavailableStream(db, pageUrl) {
  db.prepare("DELETE FROM match_highlight_streams WHERE page_url = ?").run(pageUrl);
  db.prepare(
    `UPDATE match_highlights
        SET payload = json_set(payload, '$.matched', 0, '$.unavailable', 1)
      WHERE json_extract(payload, '$.pageUrl') = ?`,
  ).run(pageUrl);
}

function refreshStreamRow(db, pageUrl) {
  db.prepare("UPDATE match_highlight_streams SET updated_at = ? WHERE page_url = ?").run(
    Date.now(),
    pageUrl,
  );
}

/* ------------------------------------------------------------------ *
 * 锁 / 主流程
 * ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, Math.max(0, ms)));

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 原子锁：mkdir 成功即抢到；锁内有 owner.json（pid/host/at）。 */
export function acquireLock(lockDir, log) {
  const write = (pid) => {
    mkdirSync(lockDir);
    writeFileSync(
      join(lockDir, "owner.json"),
      `${JSON.stringify({ pid, host: "server", at: Date.now() })}\n`,
    );
  };
  try {
    write(process.pid);
    return true;
  } catch {
    try {
      const owner = JSON.parse(readFileSync(join(lockDir, "owner.json"), "utf8"));
      if (!pidAlive(Number(owner.pid))) {
        rmSync(lockDir, { recursive: true, force: true });
        write(process.pid);
        log?.("[resolver] 回收失效锁（owner 进程不存在）");
        return true;
      }
    } catch {
      /* noop */
    }
    return false;
  }
}

export function releaseLock(lockDir, log) {
  try {
    const owner = JSON.parse(readFileSync(join(lockDir, "owner.json"), "utf8"));
    if (Number(owner.pid) !== process.pid) {
      log?.("[resolver] 锁不属于本进程，跳过释放");
      return;
    }
  } catch {
    /* noop */
  }
  try {
    rmSync(lockDir, { recursive: true, force: true });
  } catch {
    /* noop */
  }
}

function printSummary(summary) {
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const started = Date.now();
  const log = (message) => console.error(message);
  const summary = {
    ok: true,
    scanned: 0,
    fresh: 0,
    backedOff: 0,
    resolved: 0,
    failed: 0,
    skipped: 0,
    cleaned: 0,
    dryRun: args.dryRun,
    rows: [],
  };

  const env = loadEnv();
  const proxyBase = readProxyBase(env);
  if (!proxyBase) {
    log("[resolver] 缺少 NEXT_PUBLIC_HL_PROXY_BASE（.env.local / 环境变量）");
    process.exitCode = 2;
    return;
  }
  const dbPath = resolve(PROJECT_ROOT, args.db ?? ".data/onefootball.db");
  if (!existsSync(dbPath)) {
    log(`[resolver] 数据库不存在: ${dbPath}`);
    process.exitCode = 2;
    return;
  }
  const chromePath = findChrome(env);
  if (!chromePath) {
    log("[resolver] 未找到 Chromium/Chrome，可用 HL_RESOLVER_CHROME 指定");
    process.exitCode = 2;
    return;
  }
  const { major, ua } = buildUserAgent(chromePath);
  log(`[resolver] chrome=${chromePath} major=${major} db=${dbPath}`);

  let db;
  try {
    db = openDatabase(dbPath, log);
  } catch (error) {
    log(`[resolver] 打开数据库失败: ${error.message}`);
    process.exitCode = 2;
    return;
  }

  // 前置检查全部通过后才抢锁，避免 failed 前置条件把锁留到 stale。
  const lockDir = LOCK_PATH.replace(/\.lock$/, ".lck");
  if (!acquireLock(lockDir, log)) {
    log("[resolver] 已有实例在运行，跳过本轮");
    printSummary({ ...summary, ok: false, skipped: true, reason: "locked", elapsedMs: Date.now() - started });
    return;
  }

  const state = loadState();
  let browser = null;
  try {
    const cutoffIso = new Date(Date.now() - 21 * 24 * 3600_000).toISOString();
    let rows = [];
    if (args.pageUrl) {
      const row = findRowByPageUrl(db, args.pageUrl);
      if (row) {
        rows = [row];
      } else {
        /*
         * 没有 match_highlights 记录（未收录，或高光负缓存把 matched 写成了 false）时，
         * 定向修复仍然继续：合成一行只为走到「浏览器解析 → 写 stream 行」，
         * matchId 允许为空（只用于日志汇总）。
         */
        log(`[resolver] 定向页无 match_highlights 记录，按纯页解析: ${redactUrl(args.pageUrl)}`);
        rows = [
          {
            matchId: null,
            pageUrl: args.pageUrl,
            cachedVideoId: null,
            cachedUpdatedAt: null,
            matchStatus: null,
            utcTime: null,
            fetchedAt: null,
          },
        ];
      }
    } else if (args.matchId) {
      const row = findRowByMatchId(db, args.matchId);
      if (row) rows = [row];
      else log(`[resolver] 定向 match_id 无 hoofoot 记录: ${args.matchId}`);
    } else if (args.noCacheOnly) {
      // 追平模式：只补「有集锦但还没缓存流」的页面，不动已有缓存。
      rows = listNoCacheRows(db, Math.max(args.limit, 64), cutoffIso);
    } else {
      rows = [
        ...listStaleCachedRows(db, args.limit),
        ...listNoCacheRows(db, args.limit, cutoffIso),
      ];
    }
    summary.scanned = rows.length;
    const plan = planCandidates(rows, {
      now: Date.now(),
      staleHours: args.staleHours,
      force: args.force,
      limit: args.limit,
      state,
      targeted: Boolean(args.pageUrl || args.matchId),
    });
    summary.fresh = plan.fresh;
    summary.backedOff = plan.backedOff;
    log(
      `[resolver] candidates=${rows.length} toProcess=${plan.rows.length} freshSkipped=${plan.fresh} backedOff=${plan.backedOff}`,
    );

    if (plan.rows.length === 0) {
      printSummary({ ...summary, elapsedMs: Date.now() - started });
      return;
    }

    const launched = await launchBrowser(chromePath, ua, env.HL_RESOLVER_HEADFUL === "1", log);
    browser = launched;
    let consecutiveFailures = 0;

    for (const row of plan.rows) {
      const pageUrl = String(row.pageUrl);
      const rowInfo = { matchId: row.matchId ?? null, pageUrl: redactUrl(pageUrl) };
      try {
        // 有缓存：先探活，alive 只刷新 updated_at；dead/unknown 则重解析
        if (row.cachedVideoId && !args.force) {
          const masterUrl = buildMasterUrl(proxyBase, row.cachedVideoId);
          let alive = false;
          try {
            const response = await fetch(masterUrl, {
              method: "GET",
              headers: {
                Range: "bytes=0-0",
                Origin: WORKER_PROBE_ORIGIN,
                Referer: WORKER_PROBE_REFERER,
              },
              signal: AbortSignal.timeout(5000),
            });
            alive = classifyProbeStatus(response.status) === "ok";
            try {
              await response.body?.cancel?.();
            } catch {
              /* noop */
            }
          } catch {
            alive = false;
          }
          if (alive) {
            summary.fresh += 1;
            if (!args.dryRun) refreshStreamRow(db, pageUrl);
            summary.rows.push({ ...rowInfo, action: "fresh" });
            continue;
          }
        }

        const cdp = await ensureCdp(browser, log);
        const pageStarted = Date.now();
        const result = await resolvePage(cdp, pageUrl, {
          proxyBase,
          timeoutMs: args.timeoutSec * 1000,
          log,
        });
        if (!result.ok) {
          const reason = result.reason;
          if (reason === "no_video_button") {
            // 死缓存 + 上游已无视频：清缓存并隐藏卡片；无缓存 + 无视频：同样隐藏，避免假播放按钮。
            if (!args.dryRun) clearUnavailableStream(db, pageUrl);
            if (row.cachedVideoId) summary.cleaned = (summary.cleaned ?? 0) + 1;
            else summary.skipped += 1;
            state[pageUrl] = { lastAttempt: Date.now(), result: "no_video_button" };
            summary.rows.push({ ...rowInfo, action: row.cachedVideoId ? "cleaned" : "skipped", reason });
          } else {
            summary.failed += 1;
            consecutiveFailures += 1;
            summary.rows.push({
              ...rowInfo,
              action: "failed",
              reason,
              elapsedMs: Date.now() - pageStarted,
            });
          }
          continue;
        }
        consecutiveFailures = 0;
        if (!args.dryRun) upsertStreamRow(db, pageUrl, result.preferred, result.variants);
        delete state[pageUrl];
        summary.resolved += 1;
        summary.rows.push({
          ...rowInfo,
          action: args.dryRun ? "resolved(dry)" : "resolved",
          videoId: result.preferred.videoId,
          variants: result.variants.length,
          elapsedMs: Date.now() - pageStarted,
        });
      } catch (error) {
        summary.failed += 1;
        consecutiveFailures += 1;
        summary.rows.push({ ...rowInfo, action: "failed", reason: error.message });
        if (consecutiveFailures >= 2) {
          log("[resolver] 连续失败，重启浏览器");
          await killBrowser(browser);
          browser = await launchBrowser(chromePath, ua, env.HL_RESOLVER_HEADFUL === "1", log);
          consecutiveFailures = 0;
        }
      }
    }
    summary.ok = summary.failed === 0;
  } catch (error) {
    summary.ok = false;
    summary.error = error.message;
    // 浏览器/环境类失败 → 退出码 2，便于 cron 监控区分
    const setupFailure =
      /Chromium|CDP|数据库|缺少|webSocket/i.test(String(error?.message ?? "")) ||
      /launchBrowser|openDatabase|loadEnv/.test(String(error?.stack ?? ""));
    process.exitCode = setupFailure ? 2 : 1;
  } finally {
    await killBrowser(browser);
    try {
      db?.close();
    } catch {
      /* noop */
    }
    saveState(state, log);
    releaseLock(lockDir, log);
  }
  summary.elapsedMs = Date.now() - started;
  printSummary(summary);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[resolver] 未捕获异常: ${error?.stack ?? error}`);
    process.exitCode = 1;
  });
}
