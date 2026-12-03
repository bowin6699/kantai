#!/usr/bin/env node
/**
 * `lib/entityData.ts` 中 `fmCached` 的 Round 37.5（G2）单测：
 * `staleMaxMs` 硬过期上限的三段式语义 + 回源单飞 + 失败降级。
 *
 * 覆盖：
 *   ① `age <= ttlMs`：命中缓存、不打上游、不排后台刷新；
 *   ② `ttlMs < age <= staleMaxMs`：立即返回旧值 + 后台单飞刷新（after 队列）；
 *   ③ `age > staleMaxMs`：禁止吐旧值，必须同步 await 回源，成功后写回缓存；
 *   ④ `age > staleMaxMs` 且上游超时/抛错：降级返回旧值不抛错，且 in-flight 清理
 *      —— 下一次访问会重新回源，不会永久卡死；
 *   ⑤ 同一 path 并发（硬过期 / 冷启动）：只发一次上游请求；
 *   ⑥ 不传 `staleMaxMs`：与 Round 35/37 旧行为完全一致（再旧也只走 SWR，绝不阻塞）；
 *   ⑦ `entityCacheStats()` 旧字段保留 + 新增命中计数可用。
 *   ⑧ `pageFallback` 冷启动原样透传给 `fm()`（替身模块断言同一对象引用 / pick 同一函数）；
 *   ⑨ 字符串 pageFallback 透传；`FM_ENTITY_CACHE=0` 退化路径同样透传且不读写缓存；
 *   ⑩ 带 pageFallback 的冷启动之后：fresh 命中不回源、过期走 SWR 的行为不退化；
 *   ⑪ 硬过期 blocking 仍走 `fmRefresh()`（不带 pageFallback），不误用冷启动兜底；
 *   ⑫ 真实 `fm()` 链路：API 401 时 string pageFallback 经 `__NEXT_DATA__` 兜底并缓存。
 *
 * 为了让实体模块能在纯 Node 下加载并确定性控制时间/上游：
 *   - `module.registerHooks` 把 `next/server` 的 `after()` 换成「任务入队」，测试手动 flush；
 *   - 补一个「相对导入省略 .ts 后缀」的解析兜底（Node ESM 不做扩展名补全）；
 *   - 另以 `?fotmob-stub` 再加载一份 entityData 实例，其 `./fotmob` 被替身模块替换，
 *     用于精确观测 `fmCached` → `fm` 的 opts 透传（真实实例仍用真 fotmob.ts）；
 *   - `globalThis.fetch` 换成可编排的假上游；
 *   - `__test__.setNow()` 伪造 `Date.now()`，避免 sleep。
 *
 * 运行：node --experimental-strip-types scripts/test-fm-cached.mjs
 * 退出码：0 全过 / 1 有失败
 */

import assert from "node:assert/strict";
import { registerHooks } from "node:module";

/* ------------------------- next/server 的 after() 桩 ------------------------- */

globalThis.__ENTITY_AFTER_QUEUE = [];

/** Node ESM 不补全扩展名，而源码用的是 TS 风格 `./fotmob`；这里兜底成 `./fotmob.ts`。 */
function withTsExtension(specifier) {
  if (!specifier.startsWith(".")) return null;
  if (/\.[cm]?[jt]sx?$/.test(specifier)) return null;
  return `${specifier}.ts`;
}

/**
 * `fm()` 的测试替身源码：把每次调用（`path` + 完整 `opts`）原样记进
 * `globalThis.__FM_STUB_CALLS`，用来断言 `fmCached` 是否把 `pageFallback`
 * **原样**（同一引用）透传下去。真实 `entityData.ts` 用的仍是真 `fotmob.ts`；
 * 只有带 `?fotmob-stub` 标记的第二个实例走这里（见下方 resolve/load 钩子）。
 */
const STUB_FOTMOB_SOURCE = `
const g = globalThis;
export async function fm(path, opts) {
  g.__FM_STUB_CALLS.push({ kind: "fm", path, opts });
  if (g.__FM_STUB_FAIL) throw new Error("stub fm failed");
  return { stub: true, seq: g.__FM_STUB_SEQ++ };
}
export async function fmRefresh(path) {
  g.__FM_STUB_CALLS.push({ kind: "fmRefresh", path });
  return JSON.stringify({ stub: true, refreshed: true });
}
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") return { url: "stub:next-server", shortCircuit: true };
    // 第二个 entityData 实例（import 时带 `?fotmob-stub`）把 `./fotmob` 换成替身；
    // 不带标记的普通 import 仍然解析到真 `lib/fotmob.ts`。
    if (specifier === "./fotmob" && context.parentURL?.includes("entityData.ts?fotmob-stub")) {
      return { url: "stub:fotmob", shortCircuit: true };
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const withTs = withTsExtension(specifier);
      if (!withTs) throw error;
      return nextResolve(withTs, context);
    }
  },
  load(url, context, nextLoad) {
    if (url === "stub:next-server") {
      return {
        format: "module",
        source: "export function after(task) { globalThis.__ENTITY_AFTER_QUEUE.push(task); }",
        shortCircuit: true,
      };
    }
    if (url === "stub:fotmob") {
      return { format: "module", source: STUB_FOTMOB_SOURCE, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// 必须让进程内缓存处于开启状态，也不允许全局故障开关干扰。
delete process.env.FM_ENTITY_CACHE;
delete process.env.FM_FORCE_FAIL;

const { fmCached, decideCacheMode, entityCacheStats, __test__ } = await import(
  "../lib/entityData.ts"
);

/**
 * 第二个 `entityData.ts` 模块实例：内部 `./fotmob` 被解析到上面的替身模块，
 * 用来精确断言「`fmCached` 把 opts（尤其 pageFallback）原样传给 fm」。
 * URL 不同 = 模块实例不同，缓存/统计与真实实例完全隔离，互不污染。
 */
globalThis.__FM_STUB_CALLS = [];
globalThis.__FM_STUB_SEQ = 0;
globalThis.__FM_STUB_FAIL = false;
const stubEntity = await import(
  new URL("../lib/entityData.ts?fotmob-stub", import.meta.url).href
);

/* ------------------------------ 假上游 / 世界 ------------------------------ */

const afterQueue = globalThis.__ENTITY_AFTER_QUEUE;

const NOW0 = 1_700_000_000_000;
const TTL = 1_000;
const STALE = 10_000;
const OPTS = { ttlMs: TTL, staleMaxMs: STALE };

/** 上游调用记录（URL 字符串）与可替换实现。 */
const upstream = {
  calls: [],
  impl: async () => jsonResponse({ v: 0 }),
};

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

globalThis.fetch = (url, init) => {
  upstream.calls.push(String(url));
  return upstream.impl(url, init);
};

/** 清空缓存/计数/时钟/after 队列，回到干净世界。 */
function resetWorld() {
  __test__.reset();
  afterQueue.length = 0;
  upstream.calls.length = 0;
  upstream.impl = async () => jsonResponse({ v: 0 });
}

/** 执行 `after()` 排队的后台刷新任务（模拟响应结束后触发的静默刷新）。 */
async function flushBackfills() {
  const queued = afterQueue.splice(0);
  await Promise.all(queued.map((task) => task()));
}

/** 清空替身实例的缓存/时钟/调用记录（以及共享的 after 队列）。 */
function resetStubWorld() {
  stubEntity.__test__.reset();
  globalThis.__FM_STUB_CALLS.length = 0;
  globalThis.__FM_STUB_SEQ = 0;
  globalThis.__FM_STUB_FAIL = false;
  afterQueue.length = 0;
}

/** 取替身模块收到的调用（kind: "fm" | "fmRefresh"）。 */
function stubCalls(kind) {
  return globalThis.__FM_STUB_CALLS.filter((call) => call.kind === kind);
}

/** 通过一次真实冷启动把 `{ v: value }` 写进缓存，返回写入的值。 */
async function seed(path, value, opts = OPTS) {
  upstream.impl = async () => jsonResponse({ v: value });
  const got = await fmCached(path, opts);
  assert.deepEqual(got, { v: value });
  return { v: value };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/* -------------------------------- 断言框架 -------------------------------- */

let pass = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failures.push({ name, err });
    console.log(`FAIL  ${name}  →  ${err instanceof Error ? err.message : String(err)}`);
  }
}

/* ---------------------------- 决策纯函数（无 I/O） --------------------------- */

await check("decideCacheMode: 三段式边界（fresh/swr/blocking）", () => {
  assert.equal(decideCacheMode(0, TTL, STALE), "fresh");
  assert.equal(decideCacheMode(TTL - 1, TTL, STALE), "fresh");
  assert.equal(decideCacheMode(TTL, TTL, STALE), "fresh"); // 边界：恰好 TTL 仍算新鲜
  assert.equal(decideCacheMode(TTL + 1, TTL, STALE), "swr");
  assert.equal(decideCacheMode(STALE, TTL, STALE), "swr"); // 边界：恰好 staleMax 仍 SWR
  assert.equal(decideCacheMode(STALE + 1, TTL, STALE), "blocking");
  assert.equal(decideCacheMode(Number.MAX_SAFE_INTEGER, TTL, STALE), "blocking");
});

await check("decideCacheMode: 不传/非法 staleMaxMs 时完全保留旧行为（永不 blocking）", () => {
  assert.equal(decideCacheMode(Number.MAX_SAFE_INTEGER, TTL), "swr");
  assert.equal(decideCacheMode(Number.MAX_SAFE_INTEGER, TTL, undefined), "swr");
  assert.equal(decideCacheMode(1_000_000, TTL, 0), "swr");
  assert.equal(decideCacheMode(1_000_000, TTL, TTL), "swr"); // <= ttl 视为无效
  assert.equal(decideCacheMode(1_000_000, TTL, Number.NaN), "swr");
  assert.equal(decideCacheMode(1_000_000, TTL, Number.POSITIVE_INFINITY), "swr");
});

/* -------------------------------- ① ttl 内 -------------------------------- */

await check("① age <= ttlMs：直接命中缓存，不打上游、不排后台刷新", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/teams?id=fresh";
  const first = await seed(path, 1);
  assert.equal(upstream.calls.length, 1);

  // 边界：恰好等于 ttl 仍应命中
  __test__.setNow(NOW0 + TTL);
  upstream.impl = async () => {
    throw new Error("ttl 内不应回源");
  };
  const second = await fmCached(path, OPTS);
  assert.deepEqual(second, first);
  assert.equal(upstream.calls.length, 1);
  assert.equal(afterQueue.length, 0);
});

/* ------------------------------ ② ttl ~ staleMax ------------------------------ */

await check("② ttl < age <= staleMaxMs：立即返回旧值 + 后台单飞刷新（after 机制）", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/teams?id=swr";
  const first = await seed(path, 1);
  const baseCalls = upstream.calls.length;

  __test__.setNow(NOW0 + TTL + 1);
  upstream.impl = async () => jsonResponse({ v: 2 });

  // 旧值立刻返回；此时后台任务只是排队（after），还没打上游。
  const oldValue = await fmCached(path, OPTS);
  assert.deepEqual(oldValue, first);
  assert.equal(upstream.calls.length, baseCalls);
  assert.equal(afterQueue.length, 1);

  // 同一 path 再命中：refreshing 单飞，不再排第二次刷新。
  const oldValue2 = await fmCached(path, OPTS);
  assert.deepEqual(oldValue2, first);
  assert.equal(afterQueue.length, 1);

  await flushBackfills();
  assert.equal(upstream.calls.length, baseCalls + 1, "后台刷新只发一次上游");
  assert.equal(__test__.inFlightRefreshCount(), 0);

  // 刷新结果已写回缓存：后续命中拿到新值且不再回源。
  __test__.setNow(NOW0 + TTL + 2);
  const refreshed = await fmCached(path, OPTS);
  assert.deepEqual(refreshed, { v: 2 });
  assert.equal(upstream.calls.length, baseCalls + 1);
});

/* ------------------------------- ③ 硬过期回源 ------------------------------- */

await check("③ age > staleMaxMs：禁止吐旧值，同步 await 回源并写回缓存", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/matchDetails?matchId=blocking";
  await seed(path, 1);
  const baseCalls = upstream.calls.length;

  __test__.setNow(NOW0 + STALE + 1);
  let releaseUpstream;
  upstream.impl = () =>
    new Promise((resolve) => {
      releaseUpstream = () => resolve(jsonResponse({ v: 2 }));
    });

  let settled = false;
  const pending = fmCached(path, OPTS).then((value) => {
    settled = true;
    return value;
  });
  await tick();
  assert.equal(settled, false, "硬过期时必须等待回源，不能先吐旧值");
  assert.equal(upstream.calls.length, baseCalls + 1);

  releaseUpstream();
  const fresh = await pending;
  assert.deepEqual(fresh, { v: 2 });
  assert.equal(afterQueue.length, 0, "阻塞路径不走 after()");

  // 已写回缓存：紧接着再请求直接命中，不再回源。
  __test__.setNow(NOW0 + STALE + 2);
  const again = await fmCached(path, OPTS);
  assert.deepEqual(again, { v: 2 });
  assert.equal(upstream.calls.length, baseCalls + 1);
});

await check("③b age === staleMaxMs：仍是 SWR 边界（只排后台刷新，不阻塞）", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/teams?id=stale-edge";
  const first = await seed(path, 1);
  const baseCalls = upstream.calls.length;

  __test__.setNow(NOW0 + STALE);
  upstream.impl = async () => jsonResponse({ v: 2 });
  const value = await fmCached(path, OPTS);
  assert.deepEqual(value, first);
  assert.equal(upstream.calls.length, baseCalls, "SWR 不应同步回源");
  assert.equal(afterQueue.length, 1);
});

/* ----------------------------- ④ 回源失败降级 ----------------------------- */

await check("④ 超 staleMaxMs 且上游超时/抛错：降级旧值不抛错，失败后清理 in-flight", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/teams?id=degrade";
  const first = await seed(path, 1);
  const baseCalls = upstream.calls.length;

  __test__.setNow(NOW0 + STALE + 1);
  upstream.impl = async () => {
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  };

  const degraded = await fmCached(path, OPTS); // 不抛 500
  assert.deepEqual(degraded, first);
  assert.equal(upstream.calls.length, baseCalls + 1);
  assert.equal(__test__.inFlightRefreshCount(), 0, "失败后必须清理 in-flight");
  assert.ok(entityCacheStats().refreshFailures >= 1);

  // 上游恢复后，下一次请求会重新回源成功（不会永久卡死在旧值）。
  upstream.impl = async () => jsonResponse({ v: 2 });
  const recovered = await fmCached(path, OPTS);
  assert.deepEqual(recovered, { v: 2 });
  assert.equal(upstream.calls.length, baseCalls + 2);
});

/* ------------------------------- ⑤ 并发去重 ------------------------------- */

await check("⑤ 同一 path 并发（硬过期）：只发一次上游请求", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/matchDetails?matchId=concurrent";
  await seed(path, 1);
  const baseCalls = upstream.calls.length;

  __test__.setNow(NOW0 + STALE + 1);
  let releaseUpstream;
  upstream.impl = () =>
    new Promise((resolve) => {
      releaseUpstream = () => resolve(jsonResponse({ v: 9 }));
    });

  const pending = [fmCached(path, OPTS), fmCached(path, OPTS), fmCached(path, OPTS)];
  await tick();
  assert.equal(upstream.calls.length, baseCalls + 1, "3 个并发调用只允许 1 次上游请求");

  releaseUpstream();
  const values = await Promise.all(pending);
  for (const value of values) assert.deepEqual(value, { v: 9 });
  assert.equal(upstream.calls.length, baseCalls + 1);
  assert.equal(__test__.inFlightRefreshCount(), 0);
});

await check("⑤b 同一 path 冷启动并发：也只发一次上游请求", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/players?id=cold-concurrent";
  let releaseUpstream;
  upstream.impl = () =>
    new Promise((resolve) => {
      releaseUpstream = () => resolve(jsonResponse({ v: 4 }));
    });

  const pending = [fmCached(path, OPTS), fmCached(path, OPTS), fmCached(path, OPTS)];
  await tick();
  assert.equal(upstream.calls.length, 1);
  assert.equal(__test__.inFlightColdCount(), 1);

  releaseUpstream();
  const values = await Promise.all(pending);
  for (const value of values) assert.deepEqual(value, { v: 4 });
  assert.equal(__test__.inFlightColdCount(), 0);
  assert.equal(upstream.calls.length, 1);
});

/* --------------------------- ⑥ 旧行为完全不变 --------------------------- */

await check("⑥ 不传 staleMaxMs：超久过期也只走 SWR（Round 35/37 旧行为不变）", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/teams?id=legacy";
  const first = await seed(path, 1, { ttlMs: TTL });
  const baseCalls = upstream.calls.length;

  __test__.setNow(NOW0 + 30 * 24 * 3_600_000); // 30 天后（远超任何合理 staleMax）
  upstream.impl = async () => jsonResponse({ v: 3 });
  const value = await fmCached(path, { ttlMs: TTL });
  assert.deepEqual(value, first, "旧值立即返回");
  assert.equal(upstream.calls.length, baseCalls, "不传 staleMaxMs 不允许同步回源");
  assert.equal(afterQueue.length, 1, "仍然排后台静默刷新");

  await flushBackfills();
  assert.equal(upstream.calls.length, baseCalls + 1);
});

/* ----------------------------- ⑦ 统计字段兼容 ----------------------------- */

await check("entityCacheStats: 旧字段（entries/bytes）保留，新增命中计数", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/teams?id=stats";
  await seed(path, 1);
  const missed = entityCacheStats();
  assert.equal(typeof missed.entries, "number");
  assert.equal(typeof missed.bytes, "number");
  assert.ok(missed.entries >= 1);
  assert.ok(missed.bytes > 0);
  assert.equal(missed.misses, 1);

  await fmCached(path, OPTS);
  const hit = entityCacheStats();
  assert.equal(hit.hits, 1);
  assert.equal(hit.misses, 1);
});

/* --------------------- ⑧ pageFallback 透传（替身 fm 精确观测） --------------------- */

await check("⑧ 冷启动 miss：pageFallback 对象原样透传给 fm（同一引用 + pick 同一函数）", async () => {
  resetStubWorld();
  stubEntity.__test__.setNow(NOW0);
  const path = "data/teams?id=passthrough-object";
  const pick = (pageProps) => pageProps;
  const pageFallback = { path: "/teams/42", pick };
  const opts = { ttlMs: TTL, staleMaxMs: STALE, pageFallback };

  const got = await stubEntity.fmCached(path, opts);
  assert.deepEqual(got, { stub: true, seq: 0 });

  const fms = stubCalls("fm");
  assert.equal(fms.length, 1, "冷启动必须调用一次 fm()");
  assert.equal(fms[0].path, path);
  assert.equal(fms[0].opts, opts, "整个 opts 原样传递（不重建对象）");
  assert.equal(
    fms[0].opts.pageFallback,
    pageFallback,
    "pageFallback 必须是同一对象引用，不得克隆 / 改造",
  );
  assert.equal(fms[0].opts.pageFallback.path, "/teams/42");
  assert.equal(fms[0].opts.pageFallback.pick, pick, "pick 也必须原样带上");
  assert.equal(stubEntity.entityCacheStats().entries, 1, "冷启动结果已写入进程内缓存");
});

await check("⑨ 字符串 pageFallback 透传；FM_ENTITY_CACHE=0 退化路径同样透传且不读写缓存", async () => {
  resetStubWorld();
  stubEntity.__test__.setNow(NOW0);
  const path = "data/teams?id=passthrough-string";
  const pageFallback = "/teams/string";
  await stubEntity.fmCached(path, { revalidate: 600, pageFallback });
  assert.equal(stubCalls("fm")[0].opts.pageFallback, pageFallback, "字符串也必须原样透传");

  // 运维开关关闭：完全退化为 fm()，但 pageFallback 仍要透传；不读也不写进程内缓存。
  const disabledFallback = { path: "/teams/disabled", pick: (pageProps) => pageProps };
  process.env.FM_ENTITY_CACHE = "0";
  try {
    await stubEntity.fmCached("data/teams?id=disabled", {
      revalidate: 600,
      pageFallback: disabledFallback,
    });
    await stubEntity.fmCached("data/teams?id=disabled", {
      revalidate: 600,
      pageFallback: disabledFallback,
    });
  } finally {
    delete process.env.FM_ENTITY_CACHE;
  }

  const fms = stubCalls("fm");
  assert.equal(fms.length, 3, "开关关闭时每次调用都直接打 fm()，不走缓存");
  assert.equal(fms[1].opts.pageFallback, disabledFallback, "关闭路径也必须原样透传（第一拍）");
  assert.equal(fms[2].opts.pageFallback, disabledFallback, "关闭路径也必须原样透传（第二拍）");
  assert.equal(stubEntity.entityCacheStats().entries, 1, "关闭缓存不得写入新条目（仅开关打开那次）");
  assert.equal(stubEntity.entityCacheStats().misses, 1, "关闭缓存时不计 miss");
});

await check("⑩ 带 pageFallback 的冷启动：二次命中 fresh 不回源，过期走 SWR 不退化", async () => {
  resetStubWorld();
  stubEntity.__test__.setNow(NOW0);
  const path = "data/teams?id=swr-with-fallback";
  const pageFallback = { path: "/teams/7", pick: (pageProps) => pageProps };
  const opts = { ttlMs: TTL, staleMaxMs: STALE, pageFallback };

  const cold = await stubEntity.fmCached(path, opts);
  assert.deepEqual(cold, { stub: true, seq: 0 });
  assert.equal(stubCalls("fm").length, 1);

  // TTL 内：fresh，不打上游、不排后台刷新。
  stubEntity.__test__.setNow(NOW0 + TTL);
  const fresh = await stubEntity.fmCached(path, opts);
  assert.deepEqual(fresh, cold);
  assert.equal(stubCalls("fm").length, 1, "fresh 命中不得回源");
  assert.equal(stubCalls("fmRefresh").length, 0);
  assert.equal(afterQueue.length, 0, "fresh 命中不排后台刷新");

  // 刚过 TTL：仍然「旧值立刻返回 + 后台单飞刷新」，冷启动带 pageFallback 不影响 SWR。
  stubEntity.__test__.setNow(NOW0 + TTL + 1);
  const stale = await stubEntity.fmCached(path, opts);
  assert.deepEqual(stale, cold);
  assert.equal(stubCalls("fm").length, 1, "SWR 不应重走冷启动 fm()");
  assert.equal(afterQueue.length, 1);
  assert.equal(stubCalls("fmRefresh").length, 0, "后台刷新在 after() 队列里，响应后才跑");

  await flushBackfills();
  assert.equal(stubCalls("fmRefresh").length, 1);
  assert.equal(stubCalls("fmRefresh")[0].path, path);

  // 刷新结果写回缓存：后续命中拿新值，不再回源。
  stubEntity.__test__.setNow(NOW0 + TTL + 2);
  const refreshed = await stubEntity.fmCached(path, opts);
  assert.deepEqual(refreshed, { stub: true, refreshed: true });
  assert.equal(stubCalls("fm").length, 1);
  assert.equal(stubCalls("fmRefresh").length, 1);
});

await check("⑪ 硬过期 blocking 路径仍走 fmRefresh（不带 pageFallback），语义不变", async () => {
  resetStubWorld();
  stubEntity.__test__.setNow(NOW0);
  const path = "data/matchDetails?matchId=blocking-with-fallback";
  const pageFallback = { path: "/match/99", pick: (pageProps) => pageProps };
  const opts = { ttlMs: TTL, staleMaxMs: STALE, pageFallback };

  await stubEntity.fmCached(path, opts);
  assert.equal(stubCalls("fm").length, 1);

  stubEntity.__test__.setNow(NOW0 + STALE + 1);
  const value = await stubEntity.fmCached(path, opts);
  assert.deepEqual(value, { stub: true, refreshed: true }, "硬过期必须同步回源拿新值，不能吐旧值");
  assert.equal(stubCalls("fm").length, 1, "blocking 不得重走带 pageFallback 的冷启动 fm()");
  assert.equal(stubCalls("fmRefresh").length, 1, "blocking 走 refreshBody → fmRefresh()");
  assert.equal(afterQueue.length, 0, "blocking 不是后台刷新，不排 after()");
  assert.equal(stubEntity.entityCacheStats().blockingRefreshes, 1);
});

/* ------------------- ⑫ 真实 fm() 链路：HTML 兜底端到端 ------------------- */

await check("⑫ 真实 fm 链路：API 401 时 string pageFallback 经 __NEXT_DATA__ 兜底并缓存", async () => {
  resetWorld();
  __test__.setNow(NOW0);
  const path = "data/teams?id=fallback-http";
  const pagePath = "/teams/fallback-http";
  const pageProps = { id: 123, name: "Fallback FC", squads: [{ id: 9 }] };

  upstream.impl = async (url) => {
    const u = String(url);
    if (u.includes("/api/data/teams")) {
      return new Response("missing", { status: 401, headers: { "x-mas-rejected": "missing" } });
    }
    if (u.endsWith(pagePath)) {
      const html =
        `<html><body><script id="__NEXT_DATA__" type="application/json">` +
        `${JSON.stringify({ props: { pageProps } })}</script></body></html>`;
      return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
    }
    return new Response("not found", { status: 404 });
  };

  const primary = await fmCached(path, { ttlMs: TTL, staleMaxMs: STALE, pageFallback: pagePath });
  assert.deepEqual(primary, pageProps, "API 401 后必须返回页面 __NEXT_DATA__ 的 pageProps");

  const calls = upstream.calls.map(String);
  assert.equal(calls.length, 2, "期望：API 一次（401）+ 页面一次（兜底）");
  assert.ok(calls[0].includes("/api/data/teams?id=fallback-http"), `第一次应打 API，实际 ${calls[0]}`);
  assert.ok(calls[1].endsWith(pagePath), "第二次应抓页面（证明 pageFallback 已透传到真 fm）");

  // 页面兜底的结果也进了进程内缓存：TTL 内再请求零上游。
  __test__.setNow(NOW0 + TTL);
  const callsBefore = upstream.calls.length;
  const cached = await fmCached(path, { ttlMs: TTL, staleMaxMs: STALE, pageFallback: pagePath });
  assert.deepEqual(cached, pageProps);
  assert.equal(upstream.calls.length, callsBefore, "fresh 命中不得再打上游");
});

/* --------------------------------- 汇总 --------------------------------- */

const total = pass + failures.length;
console.log("");
console.log(`SUMMARY  pass=${pass} fail=${failures.length} total=${total}`);
if (failures.length) {
  for (const f of failures) console.error(`\n[${f.name}]\n${f.err?.stack ?? f.err}`);
  process.exit(1);
}
process.exit(0);
