/**
 * 球队 / 联赛 / 球员页的「先秒出缓存 + 后台静默更新」层（Round 35）。
 *
 * 为什么需要：这三类页面的 SSR 都只有一次 `fm()` 上游请求（teams 286–300KB、
 * leagues 300KB+、playerData 165KB），Next Data Cache 过期后的**第一次**访问会
 * 直接阻塞在上游（线上实测 1.7–5.3s），而 `loading.tsx` 只能遮住等待、不能减少
 * 等待。这里加一层进程内小缓存：
 *
 *   - 命中且未过 TTL：毫秒级直接返回；
 *   - 命中但已过 TTL：**先返回旧值**，同时用 `after()` 在响应结束后静默刷新；
 *   - 未命中：await 上游一次（冷启动无法避免，骨架屏顶上），结果写入缓存。
 *
 * 为什么不写 `.next` ISR：Round 33/34 磁盘事故后红线是 `.next` 缓存 ≤2GB，
 * 冷门球队/球员页面一旦全量静态化会迅速撑爆磁盘。这里只放在 Node 进程内存里，
 * 上限 120 条 / 约 32MB，按最久未用淘汰；进程重启自动清空，不产生磁盘压力。
 *
 * 数据新鲜度：TTL 比 Next Data Cache（teams 600s / leagues 300s / players 3600s）
 * 更短，且过期后总是后台刷新，所以正常情况下页面看到的是「TTL 内数据」，
 * 过期时最多滞后一次刷新（秒钟级），主帅/阵容变化不会长期锁死。
 *
 * Round 37.5（G2）：新增可选 `staleMaxMs` = 硬过期上限。SWR 的旧值最多只能
 * 领先上游这么久；超过之后一律**同步回源**（失败才降级吐旧值），避免低流量
 * 场次出现「越翻越旧的快照」。三段式语义见 `decideCacheMode()`。
 * 不传 `staleMaxMs` 时行为与 Round 35/37 完全一致（永不超过 SWR）。
 *
 * 运维开关：`FM_ENTITY_CACHE=0` 关闭（退化为直接 fm()）。
 *
 * Round 38：`fmCached` 的 opts 增加 `pageFallback`（类型与 `fm()` 保持一致），
 * 仅在冷启动 miss / 开关关闭时原样透传，详见 `fmCached()` 的注释。
 */

import { after } from "next/server";
import { fm, fmRefresh } from "./fotmob";

/**
 * `fm()` 的全部选项（从上游函数签名反推，不手抄一份）。
 *
 * `pageFallback` 的具体形态由 `lib/fotmob.ts` 的 `fm()` 定义
 * （Round 38：`string | { path: string; pick?: (pageProps: unknown) => unknown }`），
 * 这里刻意**不复制**该类型：两边签名漂移时 `tsc` 会直接报错，而不是悄悄放过。
 * `fmCached()` 对它是纯粹的透传（只在冷启动 miss 时用），不解释内容。
 */
type FmOptions = NonNullable<Parameters<typeof fm>[1]>;

/** `fmCached()` 的选项：`fm()` 的选项 + 进程内缓存自己的两个 TTL 旋钮。 */
type FmCachedOptions = FmOptions & {
  /** 内存 TTL（默认按 path 推断，见 `ttlFor()`）。 */
  ttlMs?: number;
  /** SWR 硬过期上限（见 `decideCacheMode()`）；不传保持 Round 35/37 旧语义。 */
  staleMaxMs?: number;
};

interface Entry {
  /** 原始 JSON 文本（避免每次请求重复 JSON.parse 大对象） */
  body: string;
  /** 写入时间（ms） */
  at: number;
  /** 是否已有后台刷新在跑（单飞，避免并发页面重复打上游） */
  refreshing: boolean;
}

const MAX_ENTRIES = 120;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
/** 单条超过 1.5MB（联赛 payload 可能 1MB+）就不放进内存，避免把进程内存吃满。 */
const MAX_ENTRY_BYTES = 1_500_000;
/** 单条 TTL 的上界（6h）：防止调用方误传巨大值把完赛数据永久钉在内存里。 */
const MAX_TTL_MS = 6 * 3_600_000;

const cache = new Map<string, Entry>();
let totalBytes = 0;

/**
 * 可注入时钟：生产环境直接 `Date.now()`，单测用 `__test__.setNow()` 伪造。
 * 过期判定 / 写入时间都走这里，测试才能在不 sleep 的情况下构造「过期 N 秒」。
 */
let clock: (() => number) | null = null;

function now(): number {
  return clock ? clock() : Date.now();
}

/**
 * 回源单飞（in-flight 去重）：同一 path 的任何来源（后台 SWR 刷新 / 硬过期
 * 同步回源）共用一次上游请求。`finally` 里按 identity 清理 —— 失败也必须清理，
 * 否则该 path 会永久卡在「永远有一个在跑的 promise」。
 */
const inFlightRefresh = new Map<string, Promise<string>>();

/** 冷启动（完全未命中）的单飞，避免同一 path 并发首访各打一次上游。 */
const inFlightCold = new Map<string, Promise<unknown>>();

/** 命中统计（Round 37.5 新增，仅扩展 `entityCacheStats()` 的返回字段）。 */
const stats = { hits: 0, misses: 0, staleHits: 0, blockingRefreshes: 0, refreshFailures: 0 };

function enabled(): boolean {
  return process.env.FM_ENTITY_CACHE !== "0";
}

/**
 * 各页面族的内存 TTL：联赛表变化快一些，球员资料最稳。
 *
 * 调用方可以显式传 `ttlMs` 覆盖（Round 37：比赛详情按「进行中 20s / 已完赛 6h」
 * 分级，由 `lib/matchTtl.ts` 的 `matchDetailsTtlMs()` 计算后传入）。
 */
function ttlFor(path: string, ttlMs?: number): number {
  if (typeof ttlMs === "number" && Number.isFinite(ttlMs) && ttlMs > 0) {
    return Math.min(ttlMs, MAX_TTL_MS);
  }
  const p = path.split("?")[0];
  if (p.includes("data/teams")) return 120_000;
  if (p.includes("data/leagues")) return 90_000;
  if (p.includes("data/playerData") || p.includes("data/playerStats")) return 180_000;
  if (p.includes("data/matchDetails")) return 60_000;
  return 60_000;
}

/* ----------------------------- 纯决策函数 ------------------------------ */

/** 缓存命中后的取数模式（见 `decideCacheMode`）。 */
export type CacheMode = "fresh" | "swr" | "blocking";

/**
 * 三段式缓存决策（纯函数，单位 ms；供单测直接覆盖边界）：
 *
 *   - `age <= ttlMs`                   → `"fresh"`    直接返回缓存，不打上游；
 *   - `ttlMs < age <= staleMaxMs`      → `"swr"`      先返回旧值 + 后台单飞刷新；
 *   - `age > staleMaxMs`               → `"blocking"` 禁止吐旧值，同步 await 回源，
 *                                                     回源失败才降级返回旧值；
 *   - 不传 / 非法 `staleMaxMs`（含 `<= ttlMs` 的值）→ 永不进入 `"blocking"`，
 *     完全保持 Round 35/37 的「过期即 SWR」行为。
 *
 * 边界：`age === ttlMs` 算 fresh；`age === staleMaxMs` 算 swr（只有严格大于才阻塞）。
 */
export function decideCacheMode(
  ageMs: number,
  ttlMs: number,
  staleMaxMs?: number,
): CacheMode {
  const age = typeof ageMs === "number" && Number.isFinite(ageMs) && ageMs > 0 ? ageMs : 0;
  const ttl = typeof ttlMs === "number" && Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 0;
  if (age <= ttl) return "fresh";

  const staleMax =
    typeof staleMaxMs === "number" &&
    Number.isFinite(staleMaxMs) &&
    staleMaxMs > ttl
      ? staleMaxMs
      : null;
  if (staleMax !== null && age > staleMax) return "blocking";
  return "swr";
}

/* -------------------------------- 缓存层 ------------------------------- */

function evictIfNeeded(): void {
  while (cache.size > MAX_ENTRIES || totalBytes > MAX_TOTAL_BYTES) {
    const oldestKey = cache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    const old = cache.get(oldestKey);
    if (old) totalBytes -= old.body.length;
    cache.delete(oldestKey);
  }
}

function remember(path: string, body: string): void {
  if (body.length > MAX_ENTRY_BYTES) return;
  const prev = cache.get(path);
  if (prev) {
    totalBytes -= prev.body.length;
    cache.delete(path);
  }
  cache.set(path, { body, at: now(), refreshing: false });
  totalBytes += body.length;
  evictIfNeeded();
}

/**
 * 回源拿上游 JSON 原文（`fmRefresh` 自带 9s AbortSignal），同一 path 单飞。
 * 复用于：① SWR 后台刷新；② 硬过期后的同步回源。
 */
function refreshBody(path: string): Promise<string> {
  const running = inFlightRefresh.get(path);
  if (running) return running;

  const task: Promise<string> = fmRefresh(path).finally(() => {
    if (inFlightRefresh.get(path) === task) inFlightRefresh.delete(path);
  });
  inFlightRefresh.set(path, task);
  return task;
}

/** 冷启动单飞：结果只解析/入缓存一次，并发首访共享同一个 promise。 */
function loadCold<T>(path: string, opts: FmCachedOptions): Promise<T> {
  const running = inFlightCold.get(path);
  if (running) return running as Promise<T>;

  // 冷启动 miss 是唯一需要 `pageFallback` 的路径：API 401/404 时由 `fm()` 用
  // 页面 `__NEXT_DATA__` 兜底。`opts` 原样透传（含 pageFallback）。
  const started: Promise<T> = fm<T>(path, opts).then((data) => {
    try {
      remember(path, JSON.stringify(data));
    } catch {
      /* 序列化失败（不应发生）时退化为普通请求 */
    }
    return data;
  });
  const task: Promise<T> = started.finally(() => {
    if (inFlightCold.get(path) === task) inFlightCold.delete(path);
  });
  inFlightCold.set(path, task);
  return task;
}

/** 后台静默刷新：响应结束后再打上游，失败保留旧值。 */
function scheduleRefresh(path: string): void {
  const entry = cache.get(path);
  if (!entry || entry.refreshing) return;
  entry.refreshing = true;

  const run = async () => {
    try {
      const body = await refreshBody(path);
      if (body) remember(path, body);
    } catch {
      // 上游失败：保留旧缓存，下一次访问再试
      stats.refreshFailures += 1;
      const cur = cache.get(path);
      if (cur) cur.refreshing = false;
    }
  };

  try {
    after(run);
  } catch {
    // after() 只在请求上下文中可用；极端情况下退化成 fire-and-forget
    void run();
  }
}

/**
 * 读取实体数据的 SWR 版本。用法与 `fm()` 基本一致：
 *   const data = await fmCached<TeamPayloadData>(`data/teams?id=${id}`, {
 *     revalidate: 600,
 *     pageFallback: { path: `/teams/${id}`, pick: (pageProps) => ... },
 *   });
 *
 * Round 37.5 新增 `staleMaxMs`（硬过期上限）。不传时行为不变：
 *   - 命中未过期 → 直接返回；
 *   - 命中已过期 → 先返回旧值 + 后台刷新；
 *   - 未命中 → await 一次上游。
 * 传了 `staleMaxMs` 后，过期超过该上限的命中会改为同步 await 回源；
 * 回源超时/抛错则降级返回旧缓存（避免 500）。
 *
 * Round 38 新增 `pageFallback`（与 `fm()` 同类型，原样透传）：只在**冷启动 miss**
 * 和 `FM_ENTITY_CACHE=0` 退化路径上传给 `fm()`，供 API 401/404 时用页面
 * `__NEXT_DATA__` 兜底。SWR 后台刷新与硬过期回源都走 `fmRefresh()`（无
 * pageFallback，自带 9s 超时），语义保持原样。
 */
export async function fmCached<T = unknown>(
  path: string,
  opts: FmCachedOptions = {},
): Promise<T> {
  // 运维开关关闭：完全退化为直接 `fm()`，同样透传 pageFallback。
  if (!enabled()) return fm<T>(path, opts);

  const hit = cache.get(path);
  if (hit) {
    // LRU：命中即挪到末尾（Map 保持插入顺序，next() 拿到的是最久未用的）。
    cache.delete(path);
    cache.set(path, hit);

    const age = now() - hit.at;
    const mode = decideCacheMode(age, ttlFor(path, opts.ttlMs), opts.staleMaxMs);

    if (mode === "fresh") {
      stats.hits += 1;
      return JSON.parse(hit.body) as T;
    }

    if (mode === "swr") {
      // 旧行为：旧值立刻返回，响应结束后单飞刷新。
      stats.staleHits += 1;
      scheduleRefresh(path);
      return JSON.parse(hit.body) as T;
    }

    // 硬过期：禁止吐旧值，必须同步回源。并发请求共享同一次上游请求。
    stats.blockingRefreshes += 1;
    try {
      const body = await refreshBody(path);
      const data = JSON.parse(body) as T;
      remember(path, body);
      return data;
    } catch {
      // 回源超时（fmRefresh 的 9s AbortSignal）/ 抛错 / 响应不是合法 JSON：
      // 降级吐最后一次已知的值，宁可稍旧也不 500。
      stats.refreshFailures += 1;
      return JSON.parse(hit.body) as T;
    }
  }

  stats.misses += 1;
  return loadCold<T>(path, opts);
}

/** 仅供测试/运维诊断：当前缓存条目数 + 命中统计（Round 37.5 扩展，旧字段不变）。 */
export function entityCacheStats(): {
  entries: number;
  bytes: number;
  hits: number;
  misses: number;
  staleHits: number;
  blockingRefreshes: number;
  refreshFailures: number;
} {
  return { entries: cache.size, bytes: totalBytes, ...stats };
}

/**
 * 单测专用钩子（`scripts/test-fm-cached.mjs`）：清空缓存 / 伪造时钟 / 读取在跑请求数。
 * 生产代码不得调用；导出它是为了在不 sleep、不 mock 整个上游的前提下覆盖过期语义。
 */
export const __test__ = {
  reset(): void {
    cache.clear();
    totalBytes = 0;
    inFlightRefresh.clear();
    inFlightCold.clear();
    stats.hits = 0;
    stats.misses = 0;
    stats.staleHits = 0;
    stats.blockingRefreshes = 0;
    stats.refreshFailures = 0;
    clock = null;
  },
  setNow(value: number | (() => number) | null): void {
    clock = value === null ? null : typeof value === "function" ? value : () => value;
  },
  inFlightRefreshCount(): number {
    return inFlightRefresh.size;
  },
  inFlightColdCount(): number {
    return inFlightCold.size;
  },
};
