/**
 * lib/fotmobXmas.ts 单测（完全离线，不发起任何真实网络请求）。
 *
 * 运行：node scripts/test-xmas.mjs
 *
 * 覆盖点：
 * - DEFAULT_XMAS_CONSTANTS 指纹、x-mas token 的 base64 结构 / 字段 / md5 签名；
 * - md5 / base64 与 node:crypto / Buffer 的交叉验证（含多块、Unicode、填充边界）；
 * - fotmob-client 的 UTC 日期算法（含固定日期向量）；
 * - parseXmasConstants 正例 / 反例 / salt 兜底 / version 推导；
 * - FM_XMAS=0 开关、host 路由、非法 URL 只告警一次；
 * - 401 自愈：code-expired 时钟校正（±1h 夹取）、bad-signature/build-too-old 常量刷新、
 *   30s 节流、进程内单飞、刷新失败不崩溃且保留上一次好值；
 * - fetchWithXmas：签名合并、401 重试一次、不重试场景、init 透传、开关关闭行为；
 * - getXmasState 快照隔离、resetXmasCache 重置。
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";

/* ------------------------------------------------------------------ 测试基建 */

let passed = 0;
let failed = 0;
let assertions = 0;

function ok(condition, message) {
  assertions += 1;
  assert.ok(condition, message);
}

function eq(actual, expected, message) {
  assertions += 1;
  assert.deepEqual(actual, expected, message);
}

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`✗ ${name}`);
    const text = err && err.stack ? err.stack : String(err);
    for (const line of text.split("\n").slice(0, 8)) console.log(`    ${line}`);
  }
}

const md5Upper = (input) => createHash("md5").update(input, "utf8").digest("hex").toUpperCase();
const b64 = (input) => Buffer.from(input, "utf8").toString("base64");
const decodeToken = (token) => JSON.parse(Buffer.from(token, "base64").toString("utf8"));

/** 临时接管 console.warn，返回收集数组与恢复函数。 */
function captureWarn() {
  const original = console.warn;
  const lines = [];
  console.warn = (...args) => lines.push(args.map((a) => String(a)).join(" "));
  return {
    lines,
    restore() {
      console.warn = original;
    },
  };
}

/* --------------------------------------------------- 模块导入（先屏蔽告警噪音） */

const realEmitWarning = process.emitWarning.bind(process);
process.emitWarning = () => {};
const xmas = await import("../lib/fotmobXmas.ts");
process.emitWarning = realEmitWarning;

const DEFAULT = xmas.DEFAULT_XMAS_CONSTANTS;

/* --------------------------------------------------------- 离线网络守卫 / 桩 */

const realFetch = globalThis.fetch;
let networkAttempts = 0;

/** 兜底网络守卫：任何测试忘记打桩时立即失败，保证单测完全离线。 */
function networkGuard() {
  networkAttempts += 1;
  return Promise.reject(new Error("离线单测禁止真实网络请求"));
}
globalThis.fetch = networkGuard;

let calls = [];

/** 用 handler 接管 fetch，并记录每次调用的 {url, init}。记录是同步的（在 handler 前）。 */
function stubFetch(handler) {
  calls = [];
  globalThis.fetch = (input, init = {}) => {
    const url = typeof input === "string" ? input : String(input);
    calls.push({ url, init });
    return Promise.resolve(handler(url, init));
  };
}

function restoreFetch() {
  globalThis.fetch = networkGuard;
  calls = [];
}

const urlsCalled = () => calls.map((c) => c.url);

/* -------------------------------------------------------------- 线上指纹常量 */

const REAL_SALT = "78857cb2c2a2f49ae6a2fdb7e4046c4099caa8e06da4950a30da923a85ac247e";
const REAL_FOO = "production:209cc7cf6914ff1861d761c688b4e41373288c51";
const REAL_BUILD_TIME = "1796135052330";
const SALT_RE = /^[0-9a-f]{64}$/;

/* ------------------------------------------------------------ bundle fixture */

const APP_HASH = "d466354e1175d46d";
const CHUNK_URL = `https://static.fotmob.com/_next/static/chunks/pages/_app-${APP_HASH}.js`;
const PAGE_URL = "https://www.fotmob.com/";

const FIXTURE_FOO = "production:0123456789abcdef0123456789abcdef01234567";
const FIXTURE_SALT = "0123456789abcdef".repeat(4);
const FIXTURE_BUILD_TIME = "1800000000000";

/** 构造形如线上 minified bundle 的源码片段。 */
function bundleFixture(overrides = {}) {
  const foo = overrides.foo ?? FIXTURE_FOO;
  const buildTime = overrides.buildTime ?? FIXTURE_BUILD_TIME;
  const salt = overrides.salt ?? FIXTURE_SALT;
  return (
    "/* webpack bundle */var t=Date.now();" +
    'n={url:e,code:t.getTime(),foo:"' +
    foo +
    '",buildTime:"' +
    buildTime +
    '"},o=u(`${JSON.stringify(n)}' +
    salt +
    "`);" +
    "return JSON.stringify({body:n,signature:o}),void 0;"
  );
}

/** 真实线上 bundle 的可解析片段（从 static.fotmob.com 的 _app chunk 提取，含真实常量）。 */
const REAL_BUNDLE_SNIPPET =
  'r.headers["x-mas"]=((e,t=new Date(Date.now()+f))=>{let r,n={url:e,code:t.getTime(),' +
  'foo:"production:209cc7cf6914ff1861d761c688b4e41373288c51",buildTime:"1796135052330"},' +
  "o=u(`${JSON.stringify(n)}78857cb2c2a2f49ae6a2fdb7e4046c4099caa8e06da4950a30da923a85ac247e`);" +
  "return r=JSON.stringify({body:n,signature:o}),btoa(Array.from(new TextEncoder().encode(r),e=>String.fromCharCode(e)).join(\"\"))})(t)";

const PAGE_HTML = `<!doctype html><html><head><script src="${CHUNK_URL}"></script></head><body></body></html>`;

/** 刷新链路的桩：首页 HTML → _app chunk → bundle。 */
function refreshHandler(bundle = bundleFixture()) {
  return (url) => {
    if (url === PAGE_URL) {
      return new Response(PAGE_HTML, { status: 200, headers: { "content-type": "text/html" } });
    }
    if (url === CHUNK_URL) {
      return new Response(bundle, {
        status: 200,
        headers: { "content-type": "application/javascript" },
      });
    }
    throw new Error(`刷新链路出现意外请求: ${url}`);
  };
}

/** 组合桩：API 请求按队列响应，常量刷新走 refreshHandler。 */
function apiStub(responses) {
  const queue = [...responses];
  const base = refreshHandler();
  return (url) => {
    if (url === PAGE_URL || url === CHUNK_URL) return base(url);
    if (queue.length === 0) throw new Error(`API 桩已耗尽: ${url}`);
    const next = queue.shift();
    return typeof next === "function" ? next() : next;
  };
}

const fakeRejected = (reason, headers = {}) =>
  new Response("", { status: 401, headers: { "x-mas-rejected": reason, ...headers } });
const fakeOk = (body = "{}") => new Response(body, { status: 200 });

const wwwUrl = (path = "/api/data/allLeagues") => `https://www.fotmob.com${path}`;
const API_URL = wwwUrl();

/* ==================================================================== 用例 */

await test("DEFAULT_XMAS_CONSTANTS 与线上指纹一致", () => {
  eq(DEFAULT.foo, REAL_FOO);
  eq(DEFAULT.buildTime, REAL_BUILD_TIME);
  eq(DEFAULT.salt, REAL_SALT);
  eq(DEFAULT.version, "209cc7cf6914ff1861d761c688b4e41373288c51");
  ok(SALT_RE.test(DEFAULT.salt), "salt 应为 64 位小写 hex");
  eq(DEFAULT.version, DEFAULT.foo.slice("production:".length), "version 应是 foo 的版本后缀");
});

await test("xmasToken：base64 解码后 body 字段与 signature 正确", () => {
  const url = "https://www.fotmob.com/api/data/matches?date=20261201&x=1";
  const codeMs = 1796135052330 + 321;
  const token = xmas.xmasToken(url, codeMs);
  ok(/^[A-Za-z0-9+/]+={0,2}$/.test(token), "token 应为标准 base64");
  eq(token.length % 4, 0, "base64 长度应为 4 的倍数");
  const parsed = decodeToken(token);
  eq(Object.keys(parsed), ["body", "signature"], "顶层键应为 body/signature");
  eq(parsed.body.url, url);
  eq(parsed.body.code, codeMs);
  eq(parsed.body.foo, DEFAULT.foo);
  eq(parsed.body.buildTime, DEFAULT.buildTime);
  eq(parsed.signature, md5Upper(JSON.stringify(parsed.body) + DEFAULT.salt));
  ok(/^[0-9A-F]{32}$/.test(parsed.signature), "signature 应为 32 位大写 hex");
  eq(token, b64(JSON.stringify({ body: parsed.body, signature: parsed.signature })));
});

await test("xmasToken：自定义常量与 null 兜底默认常量", () => {
  const custom = {
    foo: "production:" + "a".repeat(40),
    buildTime: "1700000000000",
    salt: "f".repeat(64),
    version: "a".repeat(40),
  };
  const url = wwwUrl("/api/data/search?q=foo");
  const parsed = decodeToken(xmas.xmasToken(url, 123, custom));
  eq(parsed.body.foo, custom.foo);
  eq(parsed.body.buildTime, custom.buildTime);
  eq(parsed.signature, md5Upper(JSON.stringify(parsed.body) + custom.salt));

  // JS 侧显式传 null 时走 ?? 兜底（类型层不允许，但运行时必须健壮）。
  const withNull = decodeToken(xmas.xmasToken(url, 123, null));
  eq(withNull.body.foo, DEFAULT.foo);
  eq(withNull.signature, md5Upper(JSON.stringify(withNull.body) + DEFAULT.salt));
});

await test("xmasToken：md5/base64 与 node:crypto/Buffer 交叉验证（含填充边界与 Unicode）", () => {
  const base = "https://www.fotmob.com/api/data/";
  // url 长度 0~130 覆盖 JSON 文本在 md5 分组 55/56/63/64 边界附近的所有偏移。
  for (let extra = 0; extra <= 130; extra += 1) {
    const url = base + "a".repeat(extra);
    const parsed = decodeToken(xmas.xmasToken(url, 1700000000000));
    eq(
      parsed.signature,
      md5Upper(JSON.stringify(parsed.body) + DEFAULT.salt),
      `extra=${extra} 时签名应与 node:crypto 一致`,
    );
  }
  const unicodeUrl = "https://www.fotmob.com/api/data/search?q=足球&term=café";
  const unicodeParsed = decodeToken(xmas.xmasToken(unicodeUrl, 42));
  eq(unicodeParsed.body.url, unicodeUrl);
  eq(unicodeParsed.signature, md5Upper(JSON.stringify(unicodeParsed.body) + DEFAULT.salt));
  const huge = "https://www.fotmob.com/api/data/x?q=" + "z".repeat(5000);
  eq(
    decodeToken(xmas.xmasToken(huge, 7)).signature,
    md5Upper(JSON.stringify(decodeToken(xmas.xmasToken(huge, 7)).body) + DEFAULT.salt),
  );
});

await test("fotmobClientToken：固定日期向量与 UTC 边界", () => {
  const token = xmas.fotmobClientToken(new Date("2026-12-02T00:00:00Z"));
  eq(token, md5Upper("20261202nnarbfotmob"));
  eq(token, "7039925B8F8A467A67756A69C4EB0F74", "2026-12-02 的已知向量");
  ok(/^[0-9A-F]{32}$/.test(token));
  eq(
    xmas.fotmobClientToken(new Date("2026-12-02T23:59:59Z")),
    token,
    "UTC 同日不同时刻应一致",
  );
  const nextDay = xmas.fotmobClientToken(new Date("2026-12-03T00:00:00Z"));
  eq(nextDay, md5Upper("20261203nnarbfotmob"));
  ok(nextDay !== token, "跨 UTC 日应变化");
  // 默认参数 = 当前 UTC 日期
  const now = new Date();
  const ymd =
    String(now.getUTCFullYear()) +
    String(now.getUTCMonth() + 1).padStart(2, "0") +
    String(now.getUTCDate()).padStart(2, "0");
  eq(xmas.fotmobClientToken(), md5Upper(`${ymd}nnarbfotmob`));
});

await test("parseXmasConstants：minified fixture 正例", () => {
  const parsed = xmas.parseXmasConstants("var a=1;" + bundleFixture() + "var b=2;");
  eq(parsed, {
    foo: FIXTURE_FOO,
    buildTime: FIXTURE_BUILD_TIME,
    salt: FIXTURE_SALT,
    version: FIXTURE_FOO.slice("production:".length),
  });
});

await test("parseXmasConstants：真实线上 bundle 片段应得到已知常量", () => {
  const parsed = xmas.parseXmasConstants("!function(){var x=1;" + REAL_BUNDLE_SNIPPET + "}();");
  eq(parsed, {
    foo: REAL_FOO,
    buildTime: REAL_BUILD_TIME,
    salt: REAL_SALT,
    version: "209cc7cf6914ff1861d761c688b4e41373288c51",
  });
});

await test("parseXmasConstants：反例一律返回 null", () => {
  for (const bad of [
    "",
    "hello world",
    "<html><body>not a bundle</body></html>",
    "{}",
    "null",
    // 有 salt 但没有 foo
    `n={buildTime:"1796135052330"},o=u(\`\${JSON.stringify(n)}${FIXTURE_SALT}\`)`,
    // 有 salt 但没有 buildTime
    `n={foo:"${FIXTURE_FOO}"},o=u(\`\${JSON.stringify(n)}${FIXTURE_SALT}\`)`,
    // foo 非字符串 / buildTime 非数字
    `foo:${FIXTURE_FOO},buildTime:"abc",x="` + FIXTURE_SALT + `"`,
    // 有 foo+buildTime 但没有任何 64 位 hex
    `foo:"${FIXTURE_FOO}",buildTime:"1796135052330"`,
  ]) {
    eq(xmas.parseXmasConstants(bad), null, `应返回 null: ${bad.slice(0, 40)}`);
  }
});

await test("parseXmasConstants：salt 优先 regex，缺失时回退首个 64 位 hex", () => {
  // 优先：即便前面出现其它 64 位 hex，JSON.stringify(n)} 后跟的 salt 优先。
  const before = `stray="${"e".repeat(64)}";` + bundleFixture();
  eq(xmas.parseXmasConstants(before).salt, FIXTURE_SALT);
  // 兜底：bundle 形状缺失时取第一个 64 位 hex。
  const fallback = `foo:"${FIXTURE_FOO}",buildTime:"123",h="${"ab".repeat(32)}"`;
  eq(xmas.parseXmasConstants(fallback).salt, "ab".repeat(32));
});

await test("parseXmasConstants：version 推导优先级（foo 后缀 → 源码 40 hex → foo 本身）", () => {
  const withSuffix = `foo:"${FIXTURE_FOO}",buildTime:"1",x="` + FIXTURE_SALT + `"`;
  eq(xmas.parseXmasConstants(withSuffix).version, FIXTURE_FOO.slice("production:".length));

  const sourceHex = "9".repeat(40);
  const fromSource =
    `foo:"production:beta",buildTime:"1",v="${sourceHex}",x="` + FIXTURE_SALT + `"`;
  eq(xmas.parseXmasConstants(fromSource).version, sourceHex);

  // 没有可靠 40 hex 时直接回落 foo 原值（salt 是 64 hex，不应被切出 40 hex 尾巴）。
  const noHex = `foo:"production:beta",buildTime:"1",x="` + FIXTURE_SALT + `"`;
  eq(xmas.parseXmasConstants(noHex).version, "production:beta");
});

await test("FM_XMAS=0：signedHeaders 返回 {} 且 enabled=false，恢复后生效", async () => {
  const saved = process.env.FM_XMAS;
  xmas.resetXmasCache();
  try {
    process.env.FM_XMAS = "0";
    eq(await xmas.signedHeaders(wwwUrl()), {});
    eq(await xmas.signedHeaders("https://pub.fotmob.com/api/leagues"), {});
    eq(xmas.getXmasState().enabled, false);
    ok(networkAttempts === 0, "开关关闭时不应出网");
  } finally {
    if (saved === undefined) delete process.env.FM_XMAS;
    else process.env.FM_XMAS = saved;
  }
  eq(xmas.getXmasState().enabled, true);
  const headers = await xmas.signedHeaders(wwwUrl());
  ok(typeof headers["x-mas"] === "string", "恢复后应重新注入 x-mas");
});

await test("signedHeaders：host 路由（www/pub/裸域/子域/非 fotmob/相似域名）", async () => {
  xmas.resetXmasCache();
  const www = await xmas.signedHeaders(wwwUrl("/api/data/x"));
  ok(typeof www["x-mas"] === "string");
  eq(www["fotmob-client"], undefined);
  const decoded = decodeToken(www["x-mas"]);
  eq(decoded.body.url, wwwUrl("/api/data/x"));
  ok(Math.abs(decoded.body.code - Date.now()) < 5000, "code 应接近当前时间");

  const pub = await xmas.signedHeaders("https://pub.fotmob.com/api/leagues");
  const today = new Date();
  const ymd =
    String(today.getUTCFullYear()) +
    String(today.getUTCMonth() + 1).padStart(2, "0") +
    String(today.getUTCDate()).padStart(2, "0");
  eq(pub, { "fotmob-client": md5Upper(`${ymd}nnarbfotmob`) });
  eq(pub["x-mas"], undefined);

  ok(typeof (await xmas.signedHeaders("https://fotmob.com/api/data/x"))["x-mas"] === "string");
  ok(typeof (await xmas.signedHeaders("https://api.fotmob.com/x"))["x-mas"] === "string");
  eq(await xmas.signedHeaders("https://example.com/x"), {});
  eq(await xmas.signedHeaders("https://fotmob.com.evil.example/x"), {});
});

await test("signedHeaders：非法 URL 返回 {} 且只告警一次", async () => {
  xmas.resetXmasCache();
  const warn = captureWarn();
  try {
    eq(await xmas.signedHeaders("not a url"), {});
    eq(await xmas.signedHeaders("http://[::bad"), {});
    eq(warn.lines.length, 1, "进程内应只告警一次");
    ok(warn.lines[0].includes("signedHeaders"), "告警应包含来源标记");
  } finally {
    warn.restore();
    xmas.resetXmasCache();
  }
});

await test("冷启动不出网：fetch 全挂时 signedHeaders 仍用 DEFAULT 常量返回 x-mas", async () => {
  xmas.resetXmasCache();
  networkAttempts = 0;
  globalThis.fetch = () => {
    networkAttempts += 1;
    throw new Error("network down");
  };
  try {
    const headers = await xmas.signedHeaders(wwwUrl());
    ok(typeof headers["x-mas"] === "string");
    eq(decodeToken(headers["x-mas"]).body.foo, DEFAULT.foo);
    eq(networkAttempts, 0, "冷启动不应尝试出网");
    eq(xmas.getXmasState().constants.foo, DEFAULT.foo);
  } finally {
    restoreFetch();
  }
});

await test("handleXmasRejected：code-expired 用 date 头校正时钟并夹在 ±1h", async () => {
  xmas.resetXmasCache();
  const future = new Date(Date.now() + 90 * 60 * 1000).toUTCString();
  eq(await xmas.handleXmasRejected("code-expired", fakeRejected("code-expired", { date: future })), true);
  eq(xmas.getXmasState().skewMs, 3_600_000, "超出 1h 应夹到 +1h");
  ok(xmas.getXmasState().skewMs !== 0);

  const past = new Date(Date.now() - 90 * 60 * 1000).toUTCString();
  eq(await xmas.handleXmasRejected("code-expired", fakeRejected("code-expired", { date: past })), true);
  eq(xmas.getXmasState().skewMs, -3_600_000, "超出 1h 应夹到 -1h");

  // 小偏差应如实采用（date 头精度为秒，容忍 3s 误差）。
  const slight = new Date(Date.now() + 5000).toUTCString();
  eq(await xmas.handleXmasRejected("code-expired", fakeRejected("code-expired", { date: slight })), true);
  const skew = xmas.getXmasState().skewMs;
  ok(Math.abs(skew - 5000) <= 3000, `skew 应约为 5000ms，实际 ${skew}`);

  // 无 date 头：仍返回 true 让人重试，但不崩溃、不改变 skew。
  const before = xmas.getXmasState().skewMs;
  eq(await xmas.handleXmasRejected("code-expired", fakeRejected("code-expired")), true);
  eq(xmas.getXmasState().skewMs, before);

  // 带 skew 的签名 code 应该是 Date.now()+skew。
  const headers = await xmas.signedHeaders(wwwUrl());
  const code = decodeToken(headers["x-mas"]).body.code;
  ok(Math.abs(code - Date.now() - skew) < 5000, "签名 code 应包含 skew 校正");

  xmas.resetXmasCache();
  eq(xmas.getXmasState().skewMs, 0);
  eq(xmas.getXmasState().lastRefreshAt, 0);
});

await test("handleXmasRejected：missing / 未知原因 / 空值返回 false 且不出网", async () => {
  xmas.resetXmasCache();
  stubFetch(() => {
    throw new Error("不应出网");
  });
  try {
    eq(await xmas.handleXmasRejected("missing", fakeRejected("missing")), false);
    eq(await xmas.handleXmasRejected("some-new-reason", fakeRejected("some-new-reason")), false);
    eq(await xmas.handleXmasRejected(null, fakeRejected("missing")), false);
    eq(await xmas.handleXmasRejected("", fakeRejected("missing")), false);
    eq(calls.length, 0);
  } finally {
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("handleXmasRejected：bad-signature 触发单次刷新并提交新常量（250ms 内节流）", async () => {
  xmas.resetXmasCache();
  stubFetch(refreshHandler());
  try {
    eq(await xmas.handleXmasRejected("bad-signature", fakeRejected("bad-signature")), true);
    eq(urlsCalled(), [PAGE_URL, CHUNK_URL], "应依次抓首页与 _app chunk");
    const state = xmas.getXmasState();
    eq(state.constants, {
      foo: FIXTURE_FOO,
      buildTime: FIXTURE_BUILD_TIME,
      salt: FIXTURE_SALT,
      version: FIXTURE_FOO.slice("production:".length),
    });
    ok(state.lastRefreshAt > 0);

    // 节流窗口内再次 bad-signature：仍返回 true，但不再出网，lastRefreshAt 不变。
    const ts = state.lastRefreshAt;
    const before = calls.length;
    eq(await xmas.handleXmasRejected("bad-signature", fakeRejected("bad-signature")), true);
    eq(calls.length, before, "30s 节流内不应再次刷新");
    eq(xmas.getXmasState().lastRefreshAt, ts);
  } finally {
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("handleXmasRejected：build-too-old 与 bad-signature 同样刷新", async () => {
  xmas.resetXmasCache();
  stubFetch(refreshHandler());
  try {
    eq(await xmas.handleXmasRejected("build-too-old", fakeRejected("build-too-old")), true);
    eq(xmas.getXmasState().constants.foo, FIXTURE_FOO);
    eq(calls.length, 2);
  } finally {
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("常量刷新单飞：并发 bad-signature 共享同一次提取", async () => {
  xmas.resetXmasCache();
  const slowBase = refreshHandler();
  stubFetch((url) => new Promise((resolve) => setTimeout(() => resolve(slowBase(url)), 15)));
  try {
    const [a, b] = await Promise.all([
      xmas.handleXmasRejected("bad-signature", fakeRejected("bad-signature")),
      xmas.handleXmasRejected("bad-signature", fakeRejected("bad-signature")),
    ]);
    eq([a, b], [true, true]);
    eq(calls.length, 2, "并发刷新只应产生首页 + chunk 两次请求");
    eq(urlsCalled(), [PAGE_URL, CHUNK_URL]);
    eq(xmas.getXmasState().constants.foo, FIXTURE_FOO);
  } finally {
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("刷新失败不崩溃：保留 DEFAULT，返回 true 供调用方重试", async () => {
  xmas.resetXmasCache();
  stubFetch(() => {
    throw new Error("upstream down");
  });
  const warn = captureWarn();
  try {
    eq(await xmas.handleXmasRejected("bad-signature", fakeRejected("bad-signature")), true);
    eq(xmas.getXmasState().constants.foo, DEFAULT.foo);
    eq(xmas.getXmasState().constants.salt, DEFAULT.salt);
    ok(calls.length >= 1, "应尝试过刷新");
    eq(warn.lines.length, 1, "刷新失败只告警一次");
    // 之后签名仍可用（DEFAULT 常量）。
    const headers = await xmas.signedHeaders(wwwUrl());
    ok(typeof headers["x-mas"] === "string");
    eq(warn.lines.length, 1);
  } finally {
    warn.restore();
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("刷新失败保留上一次好常量（成功后失败不降级 DEFAULT）", async () => {
  xmas.resetXmasCache();
  stubFetch(refreshHandler());
  try {
    eq(await xmas.handleXmasRejected("bad-signature", fakeRejected("bad-signature")), true);
    eq(xmas.getXmasState().constants.foo, FIXTURE_FOO);
  } finally {
    restoreFetch();
  }
  // 把「当前时间」推后 31s 绕过节流，再让刷新失败。
  const realNow = Date.now;
  stubFetch(() => {
    throw new Error("bundle fetch failed");
  });
  const warn = captureWarn();
  try {
    Date.now = () => realNow() + 31_000;
    eq(await xmas.handleXmasRejected("bad-signature", fakeRejected("bad-signature")), true);
    eq(calls.length, 1);
    eq(xmas.getXmasState().constants.foo, FIXTURE_FOO, "失败应保留上一次好常量");
  } finally {
    Date.now = realNow;
    warn.restore();
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("fetchWithXmas：200 时注入签名并透传 init（headers/next/cache/signal）", async () => {
  xmas.resetXmasCache();
  stubFetch(() => fakeOk("{}"));
  try {
    const controller = new AbortController();
    const next = { revalidate: 60 };
    const res = await xmas.fetchWithXmas(API_URL, {
      headers: { "x-custom": "1", "user-agent": "test-ua" },
      next,
      cache: "no-store",
      signal: controller.signal,
    });
    eq(res.status, 200);
    eq(calls.length, 1);
    eq(calls[0].url, API_URL);
    eq(calls[0].init.next, next, "next 应原样透传（引用相同）");
    eq(calls[0].init.cache, "no-store");
    eq(calls[0].init.signal, controller.signal);
    const headers = calls[0].init.headers;
    ok(headers.get("x-mas") !== null, "应注入 x-mas");
    eq(await headers.get("x-custom"), "1");
    eq(await headers.get("user-agent"), "test-ua");
  } finally {
    restoreFetch();
  }
});

await test("fetchWithXmas：401 + code-expired 校正时钟后重试一次成功", async () => {
  xmas.resetXmasCache();
  stubFetch(
    apiStub([
      () =>
        new Response("", {
          status: 401,
          headers: {
            "x-mas-rejected": "code-expired",
            date: new Date(Date.now() + 60_000).toUTCString(),
          },
        }),
      () => fakeOk('{"ok":true}'),
    ]),
  );
  try {
    const res = await xmas.fetchWithXmas(API_URL, {});
    eq(res.status, 200);
    eq(urlsCalled(), [API_URL, API_URL], "应恰好重试一次");
    ok(Math.abs(xmas.getXmasState().skewMs - 60_000) <= 3000, "时钟偏移应已校正");
    const first = decodeToken(calls[0].init.headers.get("x-mas"));
    const second = decodeToken(calls[1].init.headers.get("x-mas"));
    ok(second.body.code > first.body.code, "重试签名应带上校正后的 code");
  } finally {
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("fetchWithXmas：401 + bad-signature 刷新常量后用新签名重试一次", async () => {
  xmas.resetXmasCache();
  stubFetch(
    apiStub([() => fakeRejected("bad-signature"), () => fakeOk("{}")]),
  );
  try {
    const res = await xmas.fetchWithXmas(API_URL, {});
    eq(res.status, 200);
    eq(urlsCalled(), [API_URL, PAGE_URL, CHUNK_URL, API_URL]);
    const first = decodeToken(calls[0].init.headers.get("x-mas"));
    const retried = decodeToken(calls[3].init.headers.get("x-mas"));
    eq(first.body.foo, DEFAULT.foo);
    eq(retried.body.foo, FIXTURE_FOO, "重试应使用刷新后的常量");
    eq(xmas.getXmasState().constants.foo, FIXTURE_FOO);
  } finally {
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("fetchWithXmas：401 无 x-mas-rejected 头时原样返回、不重试", async () => {
  xmas.resetXmasCache();
  stubFetch(() => new Response("", { status: 401 }));
  try {
    const res = await xmas.fetchWithXmas(API_URL, {});
    eq(res.status, 401);
    eq(calls.length, 1);
    eq(urlsCalled(), [API_URL]);
  } finally {
    restoreFetch();
  }
});

await test("fetchWithXmas：401 + rejected=missing 返回首个响应、不重试", async () => {
  xmas.resetXmasCache();
  stubFetch(() => fakeRejected("missing"));
  try {
    const res = await xmas.fetchWithXmas(API_URL, {});
    eq(res.status, 401);
    eq(calls.length, 1);
  } finally {
    restoreFetch();
  }
});

await test("fetchWithXmas：刷新失败时仍只重试一次，最后原样返回 401", async () => {
  xmas.resetXmasCache();
  // 首次 401 → 刷新链路首页就 500（提取失败）→ 仍用旧常量重试一次 → 再次 401。
  stubFetch((url) => {
    if (url === PAGE_URL) return new Response("", { status: 500 });
    return fakeRejected("bad-signature");
  });
  const warn = captureWarn();
  try {
    const res = await xmas.fetchWithXmas(API_URL, {});
    eq(res.status, 401);
    eq(urlsCalled(), [API_URL, PAGE_URL, API_URL], "刷新失败也最多重试一次，不递归");
    eq(xmas.getXmasState().constants.foo, DEFAULT.foo);
  } finally {
    warn.restore();
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("fetchWithXmas：非 401 错误不重试；非 fotmob host 不签名", async () => {
  xmas.resetXmasCache();
  stubFetch(() => new Response("boom", { status: 500 }));
  try {
    eq((await xmas.fetchWithXmas(API_URL, {})).status, 500);
    eq(calls.length, 1);
  } finally {
    restoreFetch();
  }
  stubFetch(() => fakeOk("{}"));
  try {
    await xmas.fetchWithXmas("https://example.com/api/data/x", { headers: { a: "b" } });
    eq(calls.length, 1);
    eq(calls[0].url, "https://example.com/api/data/x");
    eq(calls[0].init.headers.get("x-mas"), null);
    eq(calls[0].init.headers.get("a"), "b");
  } finally {
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("fetchWithXmas：FM_XMAS=0 时不注入任何签名头", async () => {
  const saved = process.env.FM_XMAS;
  xmas.resetXmasCache();
  stubFetch(() => fakeOk("{}"));
  try {
    process.env.FM_XMAS = "0";
    const res = await xmas.fetchWithXmas(API_URL, {});
    eq(res.status, 200);
    eq(calls.length, 1);
    eq(calls[0].init.headers.get("x-mas"), null);
    eq(calls[0].init.headers.get("fotmob-client"), null);
  } finally {
    if (saved === undefined) delete process.env.FM_XMAS;
    else process.env.FM_XMAS = saved;
    restoreFetch();
    xmas.resetXmasCache();
  }
});

await test("fetchWithXmas：存在 _nextOriginalFetch 时走原始 fetch（绕开 Data Cache key）", async () => {
  xmas.resetXmasCache();
  const rawCalls = [];
  const patched = () => Promise.reject(new Error("不应调用被 Next 补丁的 fetch"));
  patched._nextOriginalFetch = (url, init = {}) => {
    rawCalls.push({ url, init });
    return Promise.resolve(fakeOk("{}"));
  };
  globalThis.fetch = patched;
  calls = [];
  try {
    const res = await xmas.fetchWithXmas(API_URL, { next: { revalidate: 30 } });
    eq(res.status, 200);
    eq(rawCalls.length, 1, "应调用 _nextOriginalFetch 一次");
    eq(rawCalls[0].url, API_URL);
    ok(
      rawCalls[0].init.headers.get("x-mas") !== null,
      "原始 fetch 仍注入 x-mas",
    );
    eq(calls.length, 0, "不应走 patched globalThis.fetch（否则签名头会污染 Next Data Cache key）");
  } finally {
    restoreFetch();
  }
});

await test("fetchWithXmas：无 _nextOriginalFetch 时回退 globalThis.fetch", async () => {
  xmas.resetXmasCache();
  stubFetch(() => fakeOk("{}"));
  try {
    const res = await xmas.fetchWithXmas(API_URL, {});
    eq(res.status, 200);
    eq(calls.length, 1, "没有原始 fetch 时应回退 globalThis.fetch");
    ok(calls[0].init.headers.get("x-mas") !== null, "回退路径同样注入签名");
  } finally {
    restoreFetch();
  }
});

await test("getXmasState 返回隔离快照，resetXmasCache 重置全部状态", async () => {
  xmas.resetXmasCache();
  const snapshot = xmas.getXmasState();
  snapshot.constants.foo = "hacked";
  snapshot.constants.salt = "0".repeat(64);
  ok(xmas.getXmasState().constants.foo !== "hacked", "外部修改不应污染内部状态");
  eq(xmas.getXmasState().constants, DEFAULT);

  await xmas.handleXmasRejected("code-expired", fakeRejected("code-expired", { date: new Date(Date.now() + 60_000).toUTCString() }));
  ok(xmas.getXmasState().skewMs !== 0);
  xmas.resetXmasCache();
  const after = xmas.getXmasState();
  eq(after.skewMs, 0);
  eq(after.lastRefreshAt, 0);
  eq(after.constants, DEFAULT);
  eq(after.enabled, true);
});

/* ------------------------------------------------------------------ 汇总 */

restoreFetch();
globalThis.fetch = realFetch;
console.log("");
if (failed === 0) {
  console.log(`全部通过：通过 ${passed}/${passed} 条用例，断言 ${assertions} 处`);
} else {
  console.log(`存在失败：通过 ${passed}/${passed + failed} 条用例，断言 ${assertions} 处，失败 ${failed} 条`);
  process.exitCode = 1;
}
