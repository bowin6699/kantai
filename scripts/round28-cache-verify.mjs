#!/usr/bin/env node
/**
 * Round 28 服务端分级缓存 / Singleflight / 缓存头验证脚本。
 *
 * 用法（先起本地服务）：
 *   ./node_modules/.bin/next dev -p 3105
 *   node scripts/round28-cache-verify.mjs http://127.0.0.1:3105
 *
 * 验证点：
 *   1. 今日赛程 10 个并发请求，只有 1 个真正打到上游（X-Upstream-Fetch: 1），其余 9 个
 *      走进程内 singleflight / 25s 微缓存（X-Upstream-Fetch: 0）。
 *   2. 今日赛程响应头 `Cache-Control: no-store`（浏览器/代理不得缓存旧 JSON）。
 *   3. 25s 微缓存过期后再请求，重新出网（X-Upstream-Fetch: 1）。
 *   4. 历史日期 `public, s-maxage=21600`（6h），未来日期 `public, s-maxage=900`（15min）。
 *   5. /api/health/upstream 暴露 singleflight 计数（upstreamFetches / microHits）。
 *
 * 退出码：0 = 全 PASS；1 = 有 FAIL；2 = 上游不可达导致关键项 SKIP。
 */

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? "http://127.0.0.1:3105").replace(/\/+$/, "");
const SKIP_TTL_TEST = process.env.SKIP_TTL_TEST === "1";
const MICRO_CACHE_TTL_MS = 25_000;

const rows = [];
let skipped = false;

function record(name, ok, detail) {
  rows.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  —  ${detail}` : ""}`);
}

function warn(msg) {
  console.log(`WARN  ${msg}`);
}

function toCnDate(offsetDays = 0) {
  // offsetDays 与 lib/matchTtl.ts 的 cnDateKey 一致：0=今天，-1=昨天，+1=明天。
  const shifted = new Date(Date.now() + 8 * 3_600_000 + offsetDays * 86_400_000);
  return shifted.toISOString().slice(0, 10).replace(/-/g, "");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function req(path, { timeoutMs = 90_000 } = {}) {
  const at = Date.now();
  const res = await fetch(BASE + path, {
    headers: { accept: "application/json", "cache-control": "no-cache" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.text();
  const headers = {};
  res.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });
  return { status: res.status, headers, body, ms: Date.now() - at };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function main() {
  const today = toCnDate(0);
  const yesterday = toCnDate(-1);
  const history = toCnDate(-6);
  const tomorrow = toCnDate(1);

  console.log(`base=${BASE}  today(CN)=${today}  yesterday=${yesterday}  history=${history}  tomorrow=${tomorrow}`);
  console.log("");

  // 0) 重置监控计数（仅本机 host 允许）。
  const reset = await req("/api/health/upstream?reset=1");
  const resetJson = parseJson(reset.body);
  record(
    "health 重置计数",
    reset.status === 200 && !!resetJson?.guard,
    `status=${reset.status} singleflight=${resetJson?.singleflight ? "present" : "missing"}`,
  );

  // 1) 预热：让 next dev 先把路由编译好，避免并发首批请求被编译时间淹没。
  const warm = await req(`/api/fm/data/matches?date=${history}`);
  record(
    "预热请求（历史日期，编译路由）",
    warm.status === 200,
    `status=${warm.status} ${warm.ms}ms source=${warm.headers["x-data-source"] ?? "-"}`,
  );

  // 2) 今日赛程：10 个并发请求。
  const batch = await Promise.all(
    Array.from({ length: 10 }, () => req(`/api/fm/data/matches?date=${today}`).catch((e) => ({ error: e }))),
  );
  const okBatch = batch.filter((r) => !r.error && r.status === 200);
  const fetched = okBatch.filter((r) => r.headers["x-upstream-fetch"] === "1");
  const sources = [...new Set(okBatch.map((r) => r.headers["x-data-source"] ?? "-"))];
  const cc = okBatch[0]?.headers["cache-control"] ?? "";
  const bodyJson = parseJson(okBatch[0]?.body ?? "");
  const totalMs = Math.max(...okBatch.map((r) => r.ms ?? 0));
  console.log(
    `      并发 10 个今日请求： ok=${okBatch.length}/10  upstreamFetched=${fetched.length}  sources=${sources.join(",")}  max=${totalMs}ms`,
  );

  if (sources.length === 0 || sources.includes("-")) {
    skipped = true;
    warn("今日请求没有 X-Data-Source，无法确认走了 fotmob 源（服务未启动/路由未编译？）");
  }

  record(
    "今日 10 并发只出网 1 次",
    fetched.length === 1,
    `X-Upstream-Fetch:1 的响应数 = ${fetched.length}（期望 1）；其余 ${okBatch.length - fetched.length} 个为 0`,
  );
  record("今日响应 Cache-Control: no-store", /no-store/i.test(cc), `cache-control="${cc}"`);
  record(
    "今日响应带 X-Data-Source",
    !!okBatch[0]?.headers["x-data-source"],
    `x-data-source=${okBatch[0]?.headers["x-data-source"] ?? "-"}`,
  );
  record(
    "今日响应 body 可解析",
    !!bodyJson && Array.isArray(bodyJson.leagues),
    `leagues=${Array.isArray(bodyJson?.leagues) ? bodyJson.leagues.length : "n/a"} bytes=${okBatch[0]?.body?.length ?? 0}`,
  );
  record(
    "今日响应带 X-Micro-Age（至少一个）",
    okBatch.some((r) => !!r.headers["x-micro-age"]),
    `值示例=${okBatch.find((r) => r.headers["x-micro-age"])?.headers["x-micro-age"] ?? "-"}ms`,
  );

  // 3) 微缓存命中：紧接着再请求 3 次，应全部 X-Upstream-Fetch: 0。
  const hits = await Promise.all(
    Array.from({ length: 3 }, () => req(`/api/fm/data/matches?date=${today}`).catch((e) => ({ error: e }))),
  );
  const hitOk = hits.filter((r) => !r.error && r.headers["x-upstream-fetch"] === "0");
  record(
    "25s 内复用微缓存（全部 0 次出网）",
    hitOk.length === 3,
    `${hitOk.length}/3 个 X-Upstream-Fetch: 0；毫秒=${hits.map((r) => r.ms ?? "-").join("/")}`,
  );

  // 4) 健康检查里的 singleflight 指标。
  const health = parseJson((await req("/api/health/upstream")).body);
  const sf = health?.singleflight;
  record(
    "health 暴露 singleflight 指标",
    !!sf && typeof sf.upstreamFetches === "number",
    sf ? `upstreamFetches=${sf.upstreamFetches} microHits=${sf.microHits} sharedHits=${sf.sharedHits} microBytes=${sf.microBytes}` : "missing",
  );
  record(
    "统计口径：出网 1 次 / 并发合并 9 / 微缓存命中 ≥3",
    !!sf && sf.upstreamFetches === 1 && sf.sharedHits === 9 && sf.microHits >= 3,
    sf
      ? `upstreamFetches=${sf.upstreamFetches}(期望1) sharedHits=${sf.sharedHits}(期望9) microHits=${sf.microHits}(期望≥3)`
      : "-",
  );

  // 5) 历史 / 未来 / 昨天 的响应头分级。
  const hist = await req(`/api/fm/data/matches?date=${history}`);
  record(
    "历史日期 s-maxage=21600",
    hist.status === 200 && /s-maxage=21600/i.test(hist.headers["cache-control"] ?? ""),
    `status=${hist.status} cache-control="${hist.headers["cache-control"] ?? ""}"`,
  );
  const yest = await req(`/api/fm/data/matches?date=${yesterday}`);
  record(
    "昨天 s-maxage=21600",
    yest.status === 200 && /s-maxage=21600/i.test(yest.headers["cache-control"] ?? ""),
    `status=${yest.status} cache-control="${yest.headers["cache-control"] ?? ""}"`,
  );
  const fut = await req(`/api/fm/data/matches?date=${tomorrow}`);
  record(
    "明天 s-maxage=900",
    fut.status === 200 && /s-maxage=900/i.test(fut.headers["cache-control"] ?? ""),
    `status=${fut.status} cache-control="${fut.headers["cache-control"] ?? ""}"`,
  );
  record(
    "历史/未来不带 X-Upstream-Fetch（只有今天才有）",
    !("x-upstream-fetch" in hist.headers) && !("x-upstream-fetch" in fut.headers),
    `history=${hist.headers["x-upstream-fetch"] ?? "absent"} future=${fut.headers["x-upstream-fetch"] ?? "absent"}`,
  );

  // 6) 微缓存 25s 过期后，重新出网一次（可选，默认执行）。
  if (!SKIP_TTL_TEST) {
    console.log(`      等待 ${MICRO_CACHE_TTL_MS / 1000}s 让微缓存过期…`);
    await sleep(MICRO_CACHE_TTL_MS + 1_500);
    const after = await req(`/api/fm/data/matches?date=${today}`);
    record(
      "25s 后微缓存过期，重新出网",
      after.headers["x-upstream-fetch"] === "1",
      `X-Upstream-Fetch=${after.headers["x-upstream-fetch"] ?? "absent"} source=${after.headers["x-data-source"] ?? "-"} ${after.ms}ms`,
    );
  }

  const failed = rows.filter((r) => !r.ok).length;
  console.log("");
  console.log(`汇总：${rows.length - failed}/${rows.length} PASS，${failed} FAIL${skipped ? "，含 SKIP/WARN" : ""}`);
  process.exitCode = failed > 0 ? 1 : skipped ? 2 : 0;
}

main().catch((e) => {
  console.error("验证脚本异常：", e);
  process.exitCode = 1;
});
