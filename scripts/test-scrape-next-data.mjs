#!/usr/bin/env node
/**
 * lib/fotmob.ts 的 __NEXT_DATA__ 抓取 / fm() 兜底与失败重试单测（零新依赖）。
 *
 * 运行：node scripts/test-scrape-next-data.mjs
 *
 * 说明：Node 24 原生支持 type-stripping，可以直接 import lib/fotmob.ts；但该文件
 * 内部是无扩展名的相对 ESM 说明符（`import { localImage } from "./imageCache"`），
 * Node 不会自动补 `.ts`。这里用 node:module 的 registerHooks 在测试进程内补一个
 * `.ts` 解析，仅用于本测试，不修改任何生产代码。
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// ---------------------------------------------------------------- 导入被测模块
// 必须在 import lib/fotmob.ts 之前注册：把 "./imageCache" 解析成 "./imageCache.ts"。
registerHooks({
  resolve(specifier, context, nextResolve) {
    const isRelative = specifier.startsWith("./") || specifier.startsWith("../");
    const hasExtension = /\.[cm]?[jt]sx?$/.test(specifier);
    if (isRelative && !hasExtension && context.parentURL?.endsWith(".ts")) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(candidate)) return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

// Node 原生跑 .ts 会打 MODULE_TYPELESS_PACKAGE_JSON / Type Stripping 提示；
// 这是测试进程的 ESM 加载细节，和被测逻辑无关，导入期间临时压掉保持输出干净。
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = (warning, ...args) => {
  const code = typeof args[0] === "string" ? args[0] : args[0]?.code;
  const text = typeof warning === "string" ? warning : (warning?.message ?? "");
  if (code === "MODULE_TYPELESS_PACKAGE_JSON" || /Type Stripping/i.test(text)) return;
  emitWarning(warning, ...args);
};

const globalFetch = globalThis.fetch;
delete process.env.FM_FORCE_FAIL;

const fotmobUrl = new URL("../lib/fotmob.ts", import.meta.url);
const fotmobSource = readFileSync(fotmobUrl, "utf8");
const { fm, scrapeNextData, revalidateFor, FM_ORIGIN } = await import(fotmobUrl.href);
process.emitWarning = emitWarning;

// ------------------------------------------------------------------- 测试框架
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

let calls = [];

/** 用给定 handler 替换 globalThis.fetch，并记录每次调用的 (url, init)。 */
function stubFetch(handler) {
  calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : String(input);
    calls.push({ url, init });
    return handler(url, init);
  };
}


/** fetchWithXmas 会给 init.headers 注入 x-mas 头，可能把普通对象升级成 Headers；统一取值。 */
function headerValue(init, name) {
  if (!init.headers) return undefined;
  if (typeof init.headers.get === "function") return init.headers.get(name);
  return init.headers[name];
}

function restoreFetch() {
  globalThis.fetch = globalFetch;
}

const FM = FM_ORIGIN;

/** 构造一个 text/html Response。 */
function htmlResponse(body) {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

/** 构造一个 application/json Response。 */
function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** 生成含 __NEXT_DATA__ script 标签的页面 HTML。 */
function nextDataPage(pageProps, attrs = 'id="__NEXT_DATA__" type="application/json"') {
  return `<!DOCTYPE html><html><head><script ${attrs}>${JSON.stringify({
    props: { pageProps },
  })}</script></head><body></body></html>`;
}

// ============================================================ scrapeNextData
test("[scrapeNextData] 线上带 crossorigin 属性的 __NEXT_DATA__ 能匹配", async () => {
  const pageProps = { firstSeasonStats: { goals: 3 } };
  stubFetch((url) => {
    assert.equal(url, `${FM}/best-rated`, "应抓取传入的页面路径");
    return htmlResponse(
      `<html><head><script id="__NEXT_DATA__" type="application/json" crossorigin="anonymous">${JSON.stringify(
        { props: { pageProps } },
      )}</script></head><body></body></html>`,
    );
  });

  const got = await scrapeNextData("/best-rated");
  assert.deepEqual(got, pageProps);

  const { init } = calls[0];
  assert.equal(init.next?.revalidate, 60, "页面抓取应保持 next.revalidate=60");
  assert.equal(init.cache, undefined, "页面抓取不能设置 cache 选项");
  assert.ok(init.signal instanceof AbortSignal, "页面抓取应带 9s AbortSignal");
  assert.match(init.headers["User-Agent"], /Mozilla\/5\.0/, "应保留 UA");
});

test("[scrapeNextData] 属性乱序 / 多属性 / 单引号属性也能匹配", async () => {
  const pageProps = { standings: [{ id: 1 }] };
  const attrs =
    `type='application/json' nonce="abc123" data-turbo="false" ` +
    `id='__NEXT_DATA__' crossorigin='anonymous'`;
  stubFetch(() => htmlResponse(nextDataPage(pageProps, attrs)));
  assert.deepEqual(await scrapeNextData("/leagues/47"), pageProps);
});

test("[scrapeNextData] 缺失 __NEXT_DATA__ 标签返回 null", async () => {
  stubFetch(() =>
    htmlResponse(
      '<html><body><script type="application/json">{"props":{"pageProps":{"x":1}}}</script></body></html>',
    ),
  );
  assert.equal(await scrapeNextData("/x"), null);
});

test("[scrapeNextData] __NEXT_DATA__ 内容是非法 JSON 返回 null", async () => {
  stubFetch(() =>
    htmlResponse(
      '<html><script id="__NEXT_DATA__" type="application/json">{ this is not json }</script></html>',
    ),
  );
  assert.equal(await scrapeNextData("/x"), null);
});

test("[scrapeNextData] 页面响应非 2xx 返回 null（不 throw）", async () => {
  stubFetch(() => jsonResponse({ error: "unauthorized" }, 401));
  assert.equal(await scrapeNextData("/x"), null);
});

test("[scrapeNextData] fetch 直接抛错返回 null（不 throw）", async () => {
  stubFetch(() => {
    throw new TypeError("fetch failed");
  });
  assert.equal(await scrapeNextData("/x"), null);
});

test("[scrapeNextData] 读响应体失败返回 null（不 throw）", async () => {
  stubFetch(() => ({
    ok: true,
    status: 200,
    text: () => Promise.reject(new Error("socket hang up")),
  }));
  assert.equal(await scrapeNextData("/x"), null);
});

test("[scrapeNextData] data-id 干扰属性不会被误匹配", async () => {
  stubFetch(() =>
    htmlResponse(
      '<html><script data-id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"bad":true}}}</script><script src="/_next/static/chunks/main.js"></script></html>',
    ),
  );
  assert.equal(await scrapeNextData("/x"), null);
});

test("[scrapeNextData] pageProps 缺失返回 null，空对象原样返回", async () => {
  stubFetch(() =>
    htmlResponse('<html><script id="__NEXT_DATA__">{"props":{}}</script></html>'),
  );
  assert.equal(await scrapeNextData("/missing"), null);

  stubFetch(() => htmlResponse(nextDataPage({})));
  assert.deepEqual(await scrapeNextData("/empty"), {});
});

// =============================================================== fm() 兜底
test("[fm] 字符串 pageFallback 向后兼容：返回 props.pageProps", async () => {
  const rows = [{ rank: 1, name: "Argentina" }];
  stubFetch((url) => {
    if (url === `${FM}/api/data/fifarankings/ranking?gender=men&periodId=20261007`) {
      return jsonResponse({ error: "unauthorized" }, 401);
    }
    if (url === `${FM}/fifaranking/men`) return htmlResponse(nextDataPage(rows));
    throw new Error(`unexpected url: ${url}`);
  });

  const got = await fm("data/fifarankings/ranking?gender=men&periodId=20261007", {
    revalidate: 3600,
    pageFallback: "/fifaranking/men",
  });

  assert.deepEqual(got, rows, "字符串用法必须返回 pageProps 本身");
  assert.equal(calls.length, 2, "兜底成功后不应再走 retry");
  assert.equal(calls[1].url, `${FM}/fifaranking/men`);
  assert.equal(calls[1].init.next?.revalidate, 60, "页面抓取保持短缓存 60s");
});

test("[fm] 对象 pageFallback + pick 能取到嵌套 payload", async () => {
  const pageProps = {
    team: { details: { id: 10204, name: "Man City" }, squad: [] },
    unrelated: true,
  };
  const pickedArgs = [];
  stubFetch((url) => {
    if (url.startsWith(`${FM}/api/`)) return jsonResponse({ error: "unauthorized" }, 401);
    if (url === `${FM}/teams/10204`) return htmlResponse(nextDataPage(pageProps));
    throw new Error(`unexpected url: ${url}`);
  });

  const got = await fm("data/team?id=10204", {
    pageFallback: {
      path: "/teams/10204",
      pick: (pagePropsArg) => {
        pickedArgs.push(pagePropsArg);
        return pagePropsArg.team;
      },
    },
  });

  assert.deepEqual(got, pageProps.team, "pick 的返回值应成为 fm() 的结果");
  assert.equal(pickedArgs.length, 1, "pick 应被调用一次");
  assert.deepEqual(pickedArgs[0], pageProps, "pick 必须收到完整的 pageProps");
  assert.equal(calls.length, 2, "对象兜底成功后不应再走 retry");
});

test("[fm] 对象 pageFallback 不带 pick 时等价于字符串用法", async () => {
  const pageProps = { hello: "world" };
  stubFetch((url) =>
    url.startsWith(`${FM}/api/`)
      ? jsonResponse({ error: "bad gateway" }, 502)
      : htmlResponse(nextDataPage(pageProps)),
  );

  const got = await fm("data/league?id=47", { pageFallback: { path: "/leagues/47" } });
  assert.deepEqual(got, pageProps);
});

/** pick 失败（返回 null/undefined 或抛错）应视作兜底失败：继续走 retry，最终 throw。 */
async function expectPickFallbackFailure(pick) {
  stubFetch((url) => {
    if (url.startsWith(`${FM}/api/`)) return jsonResponse({ error: "unauthorized" }, 401);
    if (url === `${FM}/teams/10204`) return htmlResponse(nextDataPage({ team: null }));
    throw new Error(`unexpected url: ${url}`);
  });

  await assert.rejects(
    fm("data/team?id=10204", { pageFallback: { path: "/teams/10204", pick } }),
    /FotMob 401/,
    "pick 失败后应回落到 retry，retry 仍失败则 throw",
  );

  assert.equal(calls.length, 3, "API + 页面 + retry 共 3 次 fetch");
  const retry = calls[2].init;
  assert.equal(retry.cache, undefined, "retry 不能使用 cache: no-store");
  assert.equal(retry.next?.revalidate, 300, "retry 使用本次调用的 revalidate");
}

test("[fm] pick 返回 undefined 视为兜底失败", () =>
  expectPickFallbackFailure(() => undefined));

test("[fm] pick 返回 null 视为兜底失败", () => expectPickFallbackFailure(() => null));

test("[fm] pick 抛错被 catch 成兜底失败", () =>
  expectPickFallbackFailure(() => {
    throw new Error("pick boom");
  }));

// ============================================================ fm() 重试分支
test("[fm] 失败重试改用 next.revalidate（matches=30s），不再 no-store", async () => {
  stubFetch(() => jsonResponse({ error: "unauthorized" }, 401));

  await assert.rejects(fm("data/matches?date=20261201"), /FotMob 401/);

  assert.equal(calls.length, 2, "失败后只 retry 一次");
  assert.equal(calls[0].init.next?.revalidate, 30, "首次请求保持 revalidateFor 结果");

  const retry = calls[1].init;
  assert.equal(retry.cache, undefined, "retry 不得出现 cache: no-store");
  assert.equal(retry.next?.revalidate, 30, "retry 复用本次调用的 revalidate（matches=30）");
  assert.ok(retry.signal instanceof AbortSignal, "retry 仍保留 9s 超时");
  assert.match(headerValue(retry, "User-Agent"), /Mozilla\/5\.0/, "retry 保留 UA");
  assert.equal(headerValue(retry, "Referer"), `${FM}/`, "retry 保留 Referer");
});

test("[fm] 失败重试对 matchDetails 使用 20s 短缓存", async () => {
  stubFetch(() => jsonResponse({ error: "unauthorized" }, 401));

  await assert.rejects(fm("data/matchDetails?matchId=123"), /FotMob 401/);
  assert.equal(calls[1].init.next?.revalidate, 20);
});

test("[fm] 显式 opts.revalidate 优先于 revalidateFor（retry 同步使用）", async () => {
  stubFetch(() => jsonResponse({ error: "unauthorized" }, 401));

  await assert.rejects(fm("data/team?id=10204", { revalidate: 45 }), /FotMob 401/);
  assert.equal(calls[0].init.next?.revalidate, 45, "首次请求使用显式 revalidate");
  assert.equal(calls[1].init.next?.revalidate, 45, "retry 同步使用显式 revalidate");
});

test("[revalidateFor] 比赛类端点仍是 30s / 20s 短缓存", () => {
  assert.equal(revalidateFor("data/matches?date=20261201"), 30);
  assert.equal(revalidateFor("data/matchDetails?matchId=123"), 20);
  assert.equal(revalidateFor("data/team?id=10204"), 300);
});

// ============================================================== 源码级断言
/** 去掉源码注释：注释里解释「不能用 no-store」是合理的，不算重试分支代码。 */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

test('[源码] fm() 内不再出现 no-store，retry 使用 next: { revalidate }', () => {
  const start = fotmobSource.indexOf("export async function fm<");
  const end = fotmobSource.indexOf("export async function fmRefresh");
  assert.ok(start > 0, "源码里应能找到 fm()");
  assert.ok(end > start, "源码里应能找到 fmRefresh()");

  const fmCode = stripComments(fotmobSource.slice(start, end));
  assert.equal(
    /no-store/.test(fmCode),
    false,
    "fm()（含失败重试分支）不得再出现 no-store",
  );
  assert.match(
    fmCode,
    /next:\s*\{\s*revalidate\s*\}/,
    "retry 应使用 next: { revalidate } 保持可缓存语义",
  );
});

test("[源码] fmRefresh 仍保留 no-store（后台回源刷新不受影响）", () => {
  const start = fotmobSource.indexOf("export async function fmRefresh");
  const end = fotmobSource.indexOf("export async function scrapeNextData");
  assert.ok(start > 0 && end > start);
  assert.match(
    fotmobSource.slice(start, end),
    /cache:\s*"no-store"/,
    "fmRefresh 是显式回源刷新，必须保留 no-store",
  );
});

// ==================================================================== 运行器
let passed = 0;
const failures = [];

for (const { name, fn } of tests) {
  try {
    await fn();
    passed += 1;
    console.log(`  \u2713 ${name}`);
  } catch (err) {
    failures.push({ name, err });
    console.error(`  \u2717 ${name}`);
    console.error(`    ${err?.message ?? err}`);
  } finally {
    restoreFetch();
  }
}

console.log("");
if (failures.length > 0) {
  console.error(`失败 ${failures.length} 条，通过 ${passed}/${tests.length} 条`);
  for (const { name, err } of failures) {
    console.error(`\n--- ${name} ---\n${err?.stack ?? err}`);
  }
  process.exitCode = 1;
} else {
  console.log(`全部通过：通过 ${passed}/${tests.length} 条`);
}
