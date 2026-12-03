/**
 * 数据源健康状态与熔断。
 *
 * 规则（和 docs 里写的一致）：
 *  - 连续 3 次失败 → 熔断 10 分钟，这段时间直接走备用源，不再等 fotmob 超时；
 *  - 每次成功清零；
 *  - 状态同时写内存（快）与 SQLite meta（重启后仍能看见最近一次失败原因）。
 */

import { getMeta, setMeta } from "@/lib/db";

export type SourceName = "fotmob" | "espn";

export interface SourceHealth {
  fails: number;
  trips: number;
  lastError?: string;
  lastFailAt?: string;
  lastOkAt?: string;
  trippedUntil?: number;
}

const mem = new Map<SourceName, SourceHealth>();
const KEY = (s: SourceName) => `health:${s}`;
const FAIL_THRESHOLD = 3;
const TRIP_MS = 10 * 60_000;

function read(s: SourceName): SourceHealth {
  const hit = mem.get(s);
  if (hit) return hit;
  try {
    const raw = getMeta(KEY(s));
    if (raw) {
      const parsed = JSON.parse(raw) as SourceHealth;
      mem.set(s, parsed);
      return parsed;
    }
  } catch {
    /* meta 不可用时只用内存 */
  }
  const fresh: SourceHealth = { fails: 0, trips: 0 };
  mem.set(s, fresh);
  return fresh;
}

function persist(s: SourceName, h: SourceHealth): void {
  try {
    setMeta(KEY(s), JSON.stringify(h));
  } catch {
    /* 写不进去也不影响请求 */
  }
}

export function recordOk(s: SourceName): void {
  const h = read(s);
  const changed = h.fails > 0 || h.trippedUntil !== undefined;
  const stale = !h.lastOkAt || Date.now() - Date.parse(h.lastOkAt) > 300_000;
  h.fails = 0;
  h.trippedUntil = undefined;
  h.lastOkAt = new Date().toISOString();
  // 成功是常态：只在状态真的变化或超过 5 分钟才落库，避免每请求都写 SQLite
  if (changed || stale) persist(s, h);
}

export function recordFail(s: SourceName, err: string): void {
  const h = read(s);
  h.fails += 1;
  h.lastError = err.slice(0, 200);
  h.lastFailAt = new Date().toISOString();
  if (h.fails >= FAIL_THRESHOLD) {
    h.trips += 1;
    h.trippedUntil = Date.now() + TRIP_MS;
    h.fails = 0;
  }
  persist(s, h);
}

/** 熔断中？熔断期结束会自动放行（半开）。 */
export function isTripped(s: SourceName): boolean {
  const h = read(s);
  if (!h.trippedUntil) return false;
  if (Date.now() > h.trippedUntil) {
    h.trippedUntil = undefined;
    persist(s, h);
    return false;
  }
  return true;
}

/** 运维用：清空所有源的健康状态与熔断。 */
export function resetHealth(): void {
  for (const s of ["fotmob", "espn"] as SourceName[]) {
    const fresh: SourceHealth = { fails: 0, trips: 0 };
    mem.set(s, fresh);
    persist(s, fresh);
  }
}

export function snapshot(): Record<SourceName, SourceHealth & { tripped: boolean }> {
  const out = {} as Record<SourceName, SourceHealth & { tripped: boolean }>;
  for (const s of ["fotmob", "espn"] as SourceName[]) {
    const h = read(s);
    out[s] = { ...h, tripped: isTripped(s) };
  }
  return out;
}
