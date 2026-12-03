/**
 * 上游（fotmob）出口闸门 —— 令牌桶 + 运行统计。
 *
 * 目的：**我们主动给自己设一个不会被封 IP 的速率上限**，而不是等上游返回 403。
 * 实测安全线：持续 ≤3 req/s（3.1 小时 3.2 req/s 回填无 403），突发 ≤14 并发。
 * 默认取更保守的 2.5 req/s + 突发 10。
 *
 * 语义：
 *  - `allowUpstream()` 每次「真的要向上游取数」前调用；拿不到令牌就**不发请求**，
 *    由调用方改读磁盘快照（lib/fmSnapshot.ts），用户看到的是稍旧的数据而不是报错。
 *  - 这里是「自伤」限流，**绝不能**记进 lib/sources/health.ts 的熔断器（那会把
 *    fotmob 判成故障并让全站切到 ESPN）。
 *  - 进程内内存实现：当前 pm2 是 fork 单实例，成立。若将来改 cluster，
 *    总速率 = RPS × 实例数，需要按实例数下调或改用共享存储。
 *
 * 运维开关：
 *  - `FM_UPSTREAM_RPS`（默认 2.5）、`FM_UPSTREAM_BURST`（默认 10）
 *  - `FM_UPSTREAM_GUARD=0` 关闭闸门，回到「不限速」的旧行为（一键回滚）
 *  - `GET/POST /api/health/upstream?reset=1` 清空统计（仅本机）
 */

const DEFAULT_RPS = 2.5;
const DEFAULT_BURST = 10;

function envNumber(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const RPS = envNumber("FM_UPSTREAM_RPS", DEFAULT_RPS, 0.2, 50);
const BURST = envNumber("FM_UPSTREAM_BURST", DEFAULT_BURST, 1, 200);

export interface GuardStats {
  /** 闸门建立时间（ISO） */
  since: string;
  /** 允许通过的取数次数（≈ 上游请求数；命中 Next 数据缓存时不会真的出网） */
  allowed: number;
  /** 被限流拒绝的次数 */
  denied: number;
  /** 因限流/失败而改读磁盘快照的次数 */
  snapshots: number;
  /** 合并掉的并发重复请求数 */
  coalesced: number;
  /** 上游返回后的异常次数（网络层/非 2xx） */
  errors: number;
  /** 当前令牌数（便于观察是否长期打满） */
  tokens: number;
  rps: number;
  burst: number;
  guardEnabled: boolean;
  resetAt?: string;
}

let tokens = BURST;
let lastRefill = Date.now();
let stats = {
  since: new Date().toISOString(),
  allowed: 0,
  denied: 0,
  snapshots: 0,
  coalesced: 0,
  errors: 0,
};

export function guardEnabled(): boolean {
  return process.env.FM_UPSTREAM_GUARD !== "0";
}

/** 补充令牌（惰性回填，无需定时器）。 */
function refill(now: number): void {
  const elapsed = (now - lastRefill) / 1000;
  if (elapsed <= 0) return;
  tokens = Math.min(BURST, tokens + elapsed * RPS);
  lastRefill = now;
}

/**
 * 是否允许发起一次上游请求。
 * 返回 false 表示调用方应改走快照/备用源，**并且不要**等下一轮令牌。
 */
export function allowUpstream(): boolean {
  if (!guardEnabled()) {
    stats.allowed += 1;
    return true;
  }
  const now = Date.now();
  refill(now);
  if (tokens < 1) {
    stats.denied += 1;
    return false;
  }
  tokens -= 1;
  stats.allowed += 1;
  return true;
}

export function noteCoalesced(): void {
  stats.coalesced += 1;
}

export function noteSnapshot(): void {
  stats.snapshots += 1;
}

export function noteError(): void {
  stats.errors += 1;
}

export function guardSnapshot(): GuardStats {
  refill(Date.now());
  return {
    ...stats,
    tokens: Number(tokens.toFixed(2)),
    rps: RPS,
    burst: BURST,
    guardEnabled: guardEnabled(),
  };
}

export function resetGuardStats(): GuardStats {
  stats = {
    since: new Date().toISOString(),
    allowed: 0,
    denied: 0,
    snapshots: 0,
    coalesced: 0,
    errors: 0,
  };
  const snap = guardSnapshot();
  return { ...snap, resetAt: new Date().toISOString() };
}
