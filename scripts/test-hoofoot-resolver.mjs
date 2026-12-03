#!/usr/bin/env node
/**
 * Round 46：hoofoot 浏览器解析器的纯函数单测（不联网、不启动浏览器）。
 * 运行：node scripts/test-hoofoot-resolver.mjs
 */

import assert from "node:assert/strict";
import {
  DEFAULT_LIMIT,
  DEFAULT_STALE_HOURS,
  DEFAULT_TIMEOUT_SEC,
  buildMasterUrl,
  buildResolvePath,
  classifyProbeStatus,
  classifyTokens,
  cleanLabel,
  isVideoId,
  orderVariants,
  parseCliArgs,
  parseEnvFile,
  parseResolvePayload,
  parseTokenSlots,
  pickPreferred,
  planCandidates,
  proxyBaseFromEnvText,
  readProxyBase,
  redactUrl,
  variantRank,
} from "./resolve-highlight-streams.mjs";

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.error(`  FAIL ${name}: ${error.message}`);
  }
}

console.log("test-hoofoot-resolver");

check("parseEnvFile 解析注释/引号", () => {
  const out = parseEnvFile(`
# comment
NEXT_PUBLIC_HL_PROXY_BASE="https://hl.bwin369.fun/"
EMPTY=
QUOTED='abc'
  `);
  assert.equal(out.NEXT_PUBLIC_HL_PROXY_BASE, "https://hl.bwin369.fun/");
  assert.equal(out.EMPTY, "");
  assert.equal(out.QUOTED, "abc");
});

check("readProxyBase 去空白与结尾斜杠", () => {
  assert.equal(readProxyBase({ NEXT_PUBLIC_HL_PROXY_BASE: " https://hl.x/ " }), "https://hl.x");
  assert.equal(readProxyBase({}), null);
  assert.equal(readProxyBase({ NEXT_PUBLIC_HL_PROXY_BASE: "   " }), null);
});

check("proxyBaseFromEnvText 从 env 文本读取", () => {
  assert.equal(proxyBaseFromEnvText("NEXT_PUBLIC_HL_PROXY_BASE=https://hl.bwin369.fun\n"), "https://hl.bwin369.fun");
});

check("buildMasterUrl 拼接", () => {
  assert.equal(
    buildMasterUrl("https://hl.bwin369.fun/", "je7mlh33ozl6"),
    "https://hl.bwin369.fun/videos/je7mlh33ozl6/master.m3u8",
  );
});

check("cleanLabel 清洗标签/实体/大写/兜底", () => {
  assert.equal(cleanLabel("<b>ext</b>", 0), "EXT");
  assert.equal(cleanLabel(" s-ext&nbsp;", 1), "S-EXT");
  assert.equal(cleanLabel("  ", 2), "v3");
});

check("variantRank 优先级", () => {
  assert.equal(variantRank("EXT"), 4);
  assert.equal(variantRank("S-EXT"), 3);
  assert.equal(variantRank("EXT HD"), 2);
  assert.equal(variantRank("EXT ES"), 1);
  assert.equal(variantRank("SH"), 0);
});

check("pickPreferred 与 orderVariants", () => {
  const variants = [
    { label: "SH", videoId: "a1", masterUrl: "u1" },
    { label: "S-EXT", videoId: "b2", masterUrl: "u2" },
    { label: "EXT", videoId: "c3", masterUrl: "u3" },
  ];
  const preferred = pickPreferred(variants);
  assert.equal(preferred.videoId, "c3");
  const ordered = orderVariants(variants, preferred);
  assert.equal(ordered[0].videoId, "c3");
  assert.deepEqual(ordered.map((item) => item.videoId), ["c3", "a1", "b2"]);
});

check("parseTokenSlots 兼容 r2s/us/r2", () => {
  const html = `<button data-token="r2s:abc" class="x">S-EXT</button>` +
    `<button data-token="us:def" data-fb>OTHER</button>` +
    `<button data-token="r2:rxi79imwwge4" aria-selected="true">EXT</button>`;
  const slots = parseTokenSlots(html);
  assert.equal(slots.length, 3);
  assert.deepEqual(slots.map((slot) => slot.token), ["r2s:abc", "us:def", "r2:rxi79imwwge4"]);
  assert.deepEqual(slots.map((slot) => slot.label.trim()).filter(Boolean), ["S-EXT", "OTHER", "EXT"]);
});

check("classifyTokens 分组", () => {
  const slots = [
    { token: "r2s:aaa", label: "EXT" },
    { token: "us:bbb", label: "" },
    { token: "r2:ccc", label: "" },
  ];
  const grouped = classifyTokens(slots);
  assert.deepEqual(grouped.r.map((slot) => slot.token), ["r2s:aaa", "r2:ccc"]);
  assert.deepEqual(grouped.u.map((slot) => slot.token), ["us:bbb"]);
});

check("buildResolvePath 正常与前缀剥离两种", () => {
  const path = buildResolvePath(["r2s:abc"], ["us:def"]);
  const parsed = new URL(path, "https://hoofoot.net");
  assert.equal(parsed.pathname, "/api/resolve");
  assert.equal(parsed.searchParams.get("r"), "r2s:abc");
  assert.equal(parsed.searchParams.get("u"), "us:def");
  const stripped = buildResolvePath(["r2s:abc"], [], true);
  assert.equal(new URL(stripped, "https://hoofoot.net").searchParams.get("r"), "abc");
});

check("parseResolvePayload 对象/字符串/非法", () => {
  assert.deepEqual(parseResolvePayload({ ids: ["a", "b"], urls: [] }), { ids: ["a", "b"], urls: [] });
  assert.deepEqual(parseResolvePayload('{"ids":["x"]}'), { ids: ["x"], urls: [] });
  assert.equal(parseResolvePayload("not json"), null);
  assert.equal(parseResolvePayload(null), null);
  assert.deepEqual(parseResolvePayload({}), { ids: [], urls: [] });
});

check("isVideoId 白名单", () => {
  assert.equal(isVideoId("je7mlh33ozl6"), true);
  assert.equal(isVideoId("r2s:abc"), false);
  assert.equal(isVideoId(""), false);
  assert.equal(isVideoId("ABC"), false);
});

check("classifyProbeStatus", () => {
  assert.equal(classifyProbeStatus(200), "ok");
  assert.equal(classifyProbeStatus(206), "ok");
  assert.equal(classifyProbeStatus(404), "dead");
  assert.equal(classifyProbeStatus(410), "dead");
  assert.equal(classifyProbeStatus(500), "unknown");
  assert.equal(classifyProbeStatus(0), "unknown");
});

check("planCandidates stale 缓存优先占半、fresh 跳过", () => {
  const now = 1_000_000_000_000;
  const rows = [
    { pageUrl: "https://hoofoot.net/full-matches/a", cachedVideoId: "x", cachedUpdatedAt: now - 60_000, matchStatus: "FT" },
    { pageUrl: "https://hoofoot.net/full-matches/b", cachedVideoId: "y", cachedUpdatedAt: now - 8 * 3600_000, matchStatus: "FT" },
    { pageUrl: "https://hoofoot.net/full-matches/c", cachedVideoId: null, cachedUpdatedAt: null, matchStatus: "FT" },
    { pageUrl: "https://hoofoot.net/full-matches/d", cachedVideoId: null, cachedUpdatedAt: null, matchStatus: "NS" },
  ];
  const plan = planCandidates(rows, { now, staleHours: 6, limit: 2 });
  assert.equal(plan.fresh, 1);
  assert.deepEqual(plan.rows.map((row) => row.pageUrl.slice(-1)), ["b", "c"]);
});

check("planCandidates 无缓存行也占位、no_video 退避生效", () => {
  const now = 1_000_000_000_000;
  const rows = [
    { pageUrl: "https://hoofoot.net/full-matches/n1", cachedVideoId: null, cachedUpdatedAt: null, matchStatus: "FT" },
    { pageUrl: "https://hoofoot.net/full-matches/n2", cachedVideoId: null, cachedUpdatedAt: null, matchStatus: "FT" },
  ];
  const state = { "https://hoofoot.net/full-matches/n1": { lastAttempt: now - 60_000, result: "no_video_button" } };
  const plan = planCandidates(rows, { now, staleHours: 6, limit: 2, state });
  assert.equal(plan.backedOff, 1);
  assert.deepEqual(plan.rows.map((row) => row.pageUrl.slice(-2)), ["n2"]);
  const forced = planCandidates(rows, { now, staleHours: 6, limit: 2, state, force: true });
  assert.equal(forced.rows.length, 2);
  const targeted = planCandidates(rows, { now, staleHours: 6, limit: 2, state, targeted: true });
  assert.equal(targeted.rows.length, 2);
});

check("planCandidates 缓存行超出半额时仍可补齐", () => {
  const now = 1_000_000_000_000;
  const rows = [
    { pageUrl: "https://hoofoot.net/full-matches/s1", cachedVideoId: "a", cachedUpdatedAt: now - 9 * 3600_000, matchStatus: "FT" },
    { pageUrl: "https://hoofoot.net/full-matches/s2", cachedVideoId: "b", cachedUpdatedAt: now - 8 * 3600_000, matchStatus: "FT" },
    { pageUrl: "https://hoofoot.net/full-matches/s3", cachedVideoId: "c", cachedUpdatedAt: now - 7 * 3600_000, matchStatus: "FT" },
  ];
  const plan = planCandidates(rows, { now, staleHours: 6, limit: 4 });
  assert.equal(plan.rows.length, 3);
  assert.deepEqual(plan.rows.map((row) => row.pageUrl.slice(-2)), ["s1", "s2", "s3"]);
});

check("parseCliArgs 默认值与钳制", () => {
  const defaults = parseCliArgs([]);
  assert.equal(defaults.limit, DEFAULT_LIMIT);
  assert.equal(defaults.staleHours, DEFAULT_STALE_HOURS);
  assert.equal(defaults.timeoutSec, DEFAULT_TIMEOUT_SEC);
  assert.equal(defaults.dryRun, false);
  const parsed = parseCliArgs([
    "--limit", "999",
    "--stale-hours", "2.5",
    "--db", "/tmp/x.db",
    "--dry-run",
    "--force",
    "--timeout-sec", "5",
  ]);
  assert.equal(parsed.limit, 50);
  assert.equal(parsed.staleHours, 2.5);
  assert.equal(parsed.db, "/tmp/x.db");
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.force, true);
  assert.equal(parsed.timeoutSec, DEFAULT_TIMEOUT_SEC);
  assert.equal(parseCliArgs(["--no-cache-only"]).noCacheOnly, true);
  const targeted = parseCliArgs(["--page-url", "https://hoofoot.net/full-matches/x", "--match-id", "123"]);
  assert.equal(targeted.pageUrl, "https://hoofoot.net/full-matches/x");
  assert.equal(targeted.matchId, "123");
});

check("redactUrl 去掉 query/hash", () => {
  assert.equal(
    redactUrl("https://hoofoot.net/full-matches/x?cb=1#top"),
    "https://hoofoot.net/full-matches/x",
  );
  assert.equal(redactUrl("not-a-url-but-short"), "not-a-url-but-short");
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  for (const failure of failures) console.error(failure.error.stack);
  process.exitCode = 1;
}
