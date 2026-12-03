/**
 * 本地写库节流 —— 防止每秒刷新的页面把同一份数据反复写进 SQLite。
 *
 * 背景：联赛页/比赛页在渲染成功后会把上游 payload「顺手写穿」到本地镜像
 * （ingestLeaguePayload / ingestMatchDetails）。这些页面是 ISR 缓存，但仍然会
 * 频繁重渲染；同一个 key 每次重渲染都开事务写库，SQLite 会成为瓶颈（单写者、
 * WAL checkpoint 抖动）。
 *
 * 策略：进程内记住「上次真正写入的时间」，60 秒内同一 key 只写一次。
 * 内存表用先进先出淘汰，最多 5 000 条，避免长尾 key 无限增长。
 *
 * 这是纯优化层：就算节流把某次写入吞掉，下一次访问也会补上；镜像永远只是兜底，
 * 主链路始终返回上游数据。
 */

const DEFAULT_TTL_MS = 60_000;
const MAX_ENTRIES = 5_000;

const lastWrite = new Map<string, number>();

/**
 * 该 key 现在是否应该写库。
 * 返回 false 表示 60 秒内已经写过，调用方跳过写库即可（不要报错）。
 */
export function shouldIngest(key: string, ttlMs: number = DEFAULT_TTL_MS): boolean {
  const now = Date.now();
  const at = lastWrite.get(key);
  if (at != null && now - at < ttlMs) return false;
  if (lastWrite.size >= MAX_ENTRIES) {
    // Map 保持插入顺序：删掉最早的一批（1/4），避免每写一条都做一次淘汰。
    const drop = Math.ceil(MAX_ENTRIES / 4);
    let i = 0;
    for (const k of lastWrite.keys()) {
      lastWrite.delete(k);
      if (++i >= drop) break;
    }
  }
  lastWrite.set(key, now);
  return true;
}

/** 清空节流表（测试/运维用）。 */
export function resetIngestThrottle(): void {
  lastWrite.clear();
}

export function ingestThrottleSize(): number {
  return lastWrite.size;
}
