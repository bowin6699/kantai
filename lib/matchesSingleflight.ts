/**
 * 今日赛程 Singleflight + 微缓存（server-only，进程内）。
 *
 * 问题：首页客户端为了刷新「正在进行」的分钟数，每 30s 轮询一次
 * `/api/fm/data/matches?date=<今天>`。高峰时 N 个用户同时刷新，BFF 会向上游
 * 发 N 次请求（现有 fetchCoalesced 只合并「同一瞬间」的并发，隔几秒的请求
 * 仍会各自出网），既烧额度又让 nginx/Next 各层缓存放大了陈旧窗口。
 *
 * 这里做两件事：
 *   1. in-flight Promise 合并：同 key 的并发请求共享同一个上游 Promise；
 *   2. 微缓存：成功后把 JSON 在内存里留 25s，25s 内的请求直接复用。
 *
 * 为什么是「按 key 的小 Map」而不是单槽：Round 32 起「今天」视图还要取一次
 * date-1 的「昨天桶」来合并跨零点仍在踢的场次（lib/todayLiveMerge.ts），
 * 两个 key 交替出现。单槽会被对方覆盖 → 每一轮都缺一个 key、重新出网，
 * 合并反而把上游请求量翻倍；改成按 key 的 Map 后两桶各自命中 25s 缓存。
 *
 * 内存约束（线上 1.8GB，pm2 单进程）：
 *   - 最多保留 4 条（今天 + 昨天 + 余量），超出按写入顺序淘汰最旧；
 *   - 单条 >2MB 不进缓存（Next Data Cache 同样有 2MB 上限，见线上日志）；
 *   - 总字节上限 4MB，防止多 key 时内存放大；
 *   - in-flight Map 上限 4 条，超出淘汰最旧，防止异常 key 撑爆内存。
 *
 * 只用于「今天」/「昨天」的赛程列表：历史/未来日期继续走 Next Data Cache（长 TTL），
 * 绝不能把 25s 微缓存套到它们身上 —— 那会把长缓存退化成短缓存。
 */

/** 微缓存有效期：任务要求 20–30s，取 25s（覆盖一个客户端轮询周期内的重复请求）。 */
export const MICRO_CACHE_TTL_MS = 25_000;

/** 单条 JSON 上限，和 Next Data Cache 的 2MB 限制对齐。 */
export const MICRO_CACHE_MAX_BYTES = 2 * 1024 * 1024;

/** 微缓存最多保留几条 key（今天/昨天两桶共存，留余量）。 */
export const MICRO_CACHE_MAX_ENTRIES = 4;

/** 微缓存总字节上限：多 key 共存时防止内存放大。 */
export const MICRO_CACHE_MAX_TOTAL_BYTES = 4 * 1024 * 1024;

const MAX_IN_FLIGHT = 4;

interface MicroEntry {
  key: string;
  at: number;
  bytes: number;
  value: unknown;
}

export interface SingleflightResult<T> {
  value: T;
  /** true = 本次请求真正发起了上游拉取（首请求）；false = 命中微缓存或被并发合并。 */
  upstreamFetched: boolean;
  /** 命中微缓存时距写入的毫秒数；非微缓存命中为 null。 */
  microAgeMs: number | null;
}

const stats = {
  microHits: 0,
  sharedHits: 0,
  upstreamFetches: 0,
  oversizedSkipped: 0,
  inflightEvictions: 0,
  lastUpstreamAt: 0,
};

/**
 * 按 key 的微缓存：Round 32 起今天视图会同时使用「今天」与「昨天」两个 key，
 * 单槽会被互相覆盖。Map 的插入顺序即淘汰顺序（写入时先 delete 再 set 移到队尾）。
 */
const micro = new Map<string, MicroEntry>();

/** 最近一次写入的 key（统计/响应头展示用；过期的会在 dropExpired 里清空）。 */
let lastMicroKey: string | null = null;

const inFlight = new Map<string, Promise<unknown>>();

function dropExpired(now = Date.now()): void {
  for (const [key, entry] of micro) {
    if (now - entry.at >= MICRO_CACHE_TTL_MS) micro.delete(key);
  }
  if (lastMicroKey && !micro.has(lastMicroKey)) lastMicroKey = null;
}

function getCached<T>(key: string, now = Date.now()): { value: T; ageMs: number } | null {
  const entry = micro.get(key);
  if (!entry) return null;
  if (now - entry.at >= MICRO_CACHE_TTL_MS) {
    micro.delete(key);
    if (lastMicroKey === key) lastMicroKey = null;
    return null;
  }
  return { value: entry.value as T, ageMs: now - entry.at };
}

function totalMicroBytes(): number {
  let total = 0;
  for (const entry of micro.values()) total += entry.bytes;
  return total;
}

/** 写入微缓存并做条数 / 总字节淘汰（最旧 = Map 插入序头部）。 */
function storeMicro(key: string, value: unknown, bytes: number): void {
  micro.delete(key); // 重新插入到队尾，保持写入顺序即淘汰顺序
  micro.set(key, { key, at: Date.now(), bytes, value });
  lastMicroKey = key;
  while (
    micro.size > MICRO_CACHE_MAX_ENTRIES ||
    totalMicroBytes() > MICRO_CACHE_MAX_TOTAL_BYTES
  ) {
    const oldest = micro.keys().next().value as string | undefined;
    // 只剩刚写入的这条时不再淘汰（单条已受 2MB 限制，保留优于丢弃）。
    if (oldest === undefined || oldest === key) break;
    micro.delete(oldest);
  }
}

/** 只读探测：命中则返回缓存值，不触发上游拉取（供令牌桶拒绝前快速返回新鲜数据）。 */
export function peekSingleflight<T>(
  key: string,
): { value: T; ageMs: number } | null {
  const now = Date.now();
  dropExpired(now);
  const cached = getCached<T>(key, now);
  if (!cached) return null;
  stats.microHits += 1;
  return cached;
}

/**
 * 单飞 + 微缓存执行器。
 *
 * @param key       缓存 key（调用方保证只传「今天 / 昨天」的赛程 key）
 * @param loader    真正拉上游的函数（抛错时不写缓存）
 * @param byteSize  估算序列化体积（用于 2MB 上限保护）
 * @param options.shouldCache 返回 false 时不写微缓存（例如上游返回非 2xx/空 body）
 */
export async function singleFlightJson<T>(
  key: string,
  loader: () => Promise<T>,
  byteSize: (value: T) => number,
  options: { shouldCache?: (value: T) => boolean } = {},
): Promise<SingleflightResult<T>> {
  const now = Date.now();
  dropExpired(now);

  const cached = getCached<T>(key, now);
  if (cached) {
    stats.microHits += 1;
    return { value: cached.value, upstreamFetched: false, microAgeMs: cached.ageMs };
  }

  const existing = inFlight.get(key);
  if (existing) {
    stats.sharedHits += 1;
    return { value: (await existing) as T, upstreamFetched: false, microAgeMs: null };
  }

  const pending = (async (): Promise<T> => {
    stats.upstreamFetches += 1;
    stats.lastUpstreamAt = Date.now();
    const value = await loader();
    const cacheable = options.shouldCache ? options.shouldCache(value) : true;
    if (!cacheable) return value;
    const bytes = byteSize(value);
    if (bytes <= MICRO_CACHE_MAX_BYTES) {
      storeMicro(key, value, bytes);
    } else {
      // 超限：宁可不缓存，也不能把大 JSON 常驻内存。
      micro.delete(key);
      if (lastMicroKey === key) lastMicroKey = null;
      stats.oversizedSkipped += 1;
    }
    return value;
  })();

  inFlight.set(key, pending);
  if (inFlight.size > MAX_IN_FLIGHT) {
    for (const oldest of inFlight.keys()) {
      if (oldest !== key) {
        inFlight.delete(oldest);
        stats.inflightEvictions += 1;
        break;
      }
    }
  }

  try {
    const value = await pending;
    return { value, upstreamFetched: true, microAgeMs: 0 };
  } finally {
    if (inFlight.get(key) === pending) inFlight.delete(key);
  }
}

/** 可观测性快照：给 /api/health/upstream 与响应头用。 */
export function singleflightStats() {
  const now = Date.now();
  dropExpired(now);
  const keys = [...micro.keys()];
  const lastKey = lastMicroKey ?? keys[keys.length - 1] ?? null;
  const lastEntry = lastKey ? micro.get(lastKey) : undefined;
  return {
    ttlMs: MICRO_CACHE_TTL_MS,
    microCached: micro.size > 0,
    /** 缓存里最近写入的 key；没有缓存时为 null。 */
    microKey: lastEntry ? lastEntry.key : null,
    microAgeMs: lastEntry ? now - lastEntry.at : null,
    /** 当前所有缓存 key（Round 32 起今天 + 昨天两桶共存）。 */
    microKeys: keys,
    microEntries: micro.size,
    /** 微缓存总占用字节数（所有 key 之和）。 */
    microBytes: micro.size > 0 ? totalMicroBytes() : null,
    inFlight: inFlight.size,
    microHits: stats.microHits,
    sharedHits: stats.sharedHits,
    upstreamFetches: stats.upstreamFetches,
    oversizedSkipped: stats.oversizedSkipped,
    inflightEvictions: stats.inflightEvictions,
    lastUpstreamAt: stats.lastUpstreamAt || null,
  };
}

/** 测试/排障用：清空微缓存与计数器（仅供服务端脚本调用）。 */
export function resetSingleflightStats(options: { keepCache?: boolean } = {}): void {
  if (!options.keepCache) {
    micro.clear();
    lastMicroKey = null;
  }
  stats.microHits = 0;
  stats.sharedHits = 0;
  stats.upstreamFetches = 0;
  stats.oversizedSkipped = 0;
  stats.inflightEvictions = 0;
  stats.lastUpstreamAt = 0;
}

/**
 * 详情页反哺（Round 34）：比赛详情确认 `finished: true` 时调用。
 *
 * 列表侧有 25s 微缓存 + 20s Next Data Cache；这段窗口内首页可能仍显示「未结束」。
 * 详情页是同一 Node 进程的 Server Component，拿到 FT 状态后顺手清掉热桶
 * （今天/昨天）的微缓存，让下一次列表轮询立刻走新鲜上游，而不是等缓存自然过期。
 *
 * - 只清 `data/matches?date=` 的微缓存，不动 Next Data Cache（fetch 层 20s 自然会过期）；
 * - 5s 内重复调用只生效一次，避免详情页被并发访问时反复清空缓存放大上游请求。
 */
let lastInvalidateAt = 0;
export function invalidateHotScheduleMicro(minGapMs = 5_000): void {
  const now = Date.now();
  if (now - lastInvalidateAt < minGapMs) return;
  let removed = 0;
  for (const key of Array.from(micro.keys())) {
    if (key.startsWith("data/matches?date=")) {
      micro.delete(key);
      removed += 1;
    }
  }
  if (removed > 0) lastInvalidateAt = now;
  if (lastMicroKey && !micro.has(lastMicroKey)) lastMicroKey = null;
}
