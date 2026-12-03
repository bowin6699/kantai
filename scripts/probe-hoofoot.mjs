#!/usr/bin/env node
/**
 * 探针：验证 lib/sources/hoofoot.ts（Hoofoot 集锦匹配 + SQLite 缓存 + 静默降级）。
 *
 * 用法（在项目根执行）：
 *   node scripts/probe-hoofoot.mjs                     # 昨天 + 今天
 *   node scripts/probe-hoofoot.mjs --date=20261124     # 指定生产 API 日期（可重复）
 *
 * 数据源是生产环境自己的 API：
 *   https://kantai.bwin369.fun/api/fm/data/matches?date=YYYYMMDD
 * 从中挑已完赛（status.finished === true）的比赛，逐场调用 getMatchHighlights，
 * 期望：已知有集锦的场次 matched:true 且只返回 pageUrl（不返回 embedUrl），
 * 有 hoofoot 页面但无视频的场次 matched:false，未完赛 / 青年队直接快速拒绝。
 *
 * 说明：Node 24 的类型擦除只能加载显式带 `.ts` 扩展名的文件，而 hoofoot.ts 内部
 * 用的是无扩展名的相对 import（Next bundler 解析）。这里注册一个 resolve hook
 * 给这类 specifier 补 `.ts`，从而无需编译、无需新增依赖即可直接跑 TS 源码。
 */
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !/\.[cm]?[jt]sx?$/.test(specifier)
      ) {
        for (const candidate of [`${specifier}.ts`, `${specifier}/index.ts`]) {
          try {
            return nextResolve(candidate, context);
          } catch {
            /* 继续尝试下一个候选 */
          }
        }
      }
      throw error;
    }
  },
});

/** 探针用独立 DB，避免污染开发库 `.data/onefootball.db`。 */
const DB_PATH = `/tmp/onefootball-hoofoot-probe-${process.pid}.db`;
process.env.ONEFOOTBALL_DB = DB_PATH;

const { getMatchHighlights } = await import("../lib/sources/hoofoot.ts");
const { countMatchHighlights } = await import("../lib/db.ts");

const API_ORIGIN = "https://kantai.bwin369.fun";
const API_PATH = "/api/fm/data/matches";
const DAY_MS = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ *
 * 参数 / 工具
 * ------------------------------------------------------------------ */

const cli = new Map();
for (const arg of process.argv.slice(2)) {
  const text = arg.replace(/^--/, "");
  const at = text.indexOf("=");
  if (at > 0) cli.set(text.slice(0, at), text.slice(at + 1));
  else cli.set(text, "1");
}

function yyyymmdd(offsetDays) {
  const day = new Date(Date.now() + offsetDays * DAY_MS);
  return day.toISOString().slice(0, 10).replace(/-/g, "");
}

const defaultDates = [yyyymmdd(-1), yyyymmdd(0)];
// 模拟赛程在生产库里有若干固定日期；默认日期取不到任何已完赛比赛时回退。
const fallbackDates = ["20261124", "20261125"];
const dateArgs = [...cli.entries()]
  .filter(([key]) => key === "date")
  .map(([, value]) => value);
const requestedDates =
  dateArgs.length > 0 ? dateArgs : [...new Set([...defaultDates, ...fallbackDates])];

function pad(text, width) {
  return String(text).padEnd(width);
}

function line(char = "─", width = 78) {
  return char.repeat(width);
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      accept: "application/json",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`);
  return response.json();
}

/** 拉取若干日期的比赛，返回已完赛 fixture 列表（按 matchId 去重）。 */
async function collectFinishedFixtures(dates) {
  const fixtures = [];
  const seen = new Set();
  for (const date of dates) {
    let payload;
    try {
      payload = await fetchJson(`${API_ORIGIN}${API_PATH}?date=${date}`);
    } catch (error) {
      console.warn(`  ! 生产 API ${date} 拉取失败：${error.message}`);
      continue;
    }
    for (const league of payload.leagues ?? []) {
      for (const match of league.matches ?? []) {
        if (!match || match.status?.finished !== true) continue;
        const id = String(match.id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        fixtures.push({
          id,
          home: match.home?.name ?? "",
          away: match.away?.name ?? "",
          utcTime: match.status?.utcTime ?? null,
          league: league.name ?? null,
          date,
        });
      }
    }
  }
  return fixtures;
}

/** 生产 API 里挑一场未完赛的比赛，用于验证「finished=false 零外网请求」。 */
function pickUnfinishedFixture(leagues, dates) {
  for (const date of dates) {
    for (const league of leagues.get(date) ?? []) {
      for (const match of league.matches ?? []) {
        if (match?.status?.finished === false) {
          return {
            id: String(match.id ?? ""),
            home: match.home?.name ?? "",
            away: match.away?.name ?? "",
            utcTime: match.status?.utcTime ?? null,
            league: league.name ?? null,
            date,
          };
        }
      }
    }
  }
  return null;
}

function makeQuery(fixture, overrides = {}) {
  return {
    matchId: fixture.id,
    homeName: fixture.home,
    awayName: fixture.away,
    utcTime: fixture.utcTime ?? null,
    finished: true,
    leagueName: fixture.league ?? null,
    ...overrides,
  };
}

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */

console.log(line("="));
console.log("Hoofoot 集锦探针 — lib/sources/hoofoot.ts");
console.log(`DB: ${DB_PATH}`);
console.log(line("="));

// 1) 拉生产 API（只用来挑比赛，失败就直接退出，说明探针环境不可用）。
const today = yyyymmdd(0);
const yesterday = yyyymmdd(-1);
const fixtures = await collectFinishedFixtures(requestedDates);
if (fixtures.length === 0) {
  console.error("❌ 生产 API 没有返回任何已完赛比赛，无法探针。");
  process.exit(2);
}
const datesWithMatches = [...new Set(fixtures.map((f) => f.date))];
console.log(
  `生产 API：${requestedDates.length} 个日期 → 已完赛 ${fixtures.length} 场（日期 ${datesWithMatches.join(",")}；今天 ${today}，昨天 ${yesterday}）`,
);

// 2) 挑已知「hoofoot 有视频」/「hoofoot 无视频」的场次；不够时用普通已完赛场次兜底。
const VIDEO_HINTS = [
  ["Arsenal", "Borussia Dortmund"],
  ["Manchester City", "Napoli"],
  ["Feyenoord", "Porto"],
  ["Bodø/Glimt", "LASK"],
  ["Bristol City", "Wrexham"],
  ["Rangers", "Aberdeen"],
];
const NO_VIDEO_HINTS = [
  ["Chapecoense", "Palmeiras"],
  ["Wolverhampton", "Derby County"],
];

function matchesPair(fixture, [homeHint, awayHint]) {
  const text = `${fixture.home} ${fixture.away}`.toLowerCase();
  return (
    text.includes(homeHint.toLowerCase()) && text.includes(awayHint.toLowerCase())
  );
}

const targets = [];
for (const hint of VIDEO_HINTS) {
  const found = fixtures.find((fixture) => matchesPair(fixture, hint));
  if (found && !targets.some((t) => t.fixture.id === found.id)) {
    targets.push({ fixture: found, expectation: "video" });
  }
  if (targets.filter((t) => t.expectation === "video").length >= 2) break;
}
for (const hint of NO_VIDEO_HINTS) {
  const found = fixtures.find((fixture) => matchesPair(fixture, hint));
  if (found && !targets.some((t) => t.fixture.id === found.id)) {
    targets.push({ fixture: found, expectation: "no-video" });
  }
  if (targets.filter((t) => t.expectation === "no-video").length >= 1) break;
}
if (!targets.some((t) => t.expectation === "video")) {
  targets.push({ fixture: fixtures[0], expectation: "unknown" });
}
if (!targets.some((t) => t.expectation === "no-video")) {
  const other = fixtures.find((f) => !targets.some((t) => t.fixture.id === f.id));
  if (other) targets.push({ fixture: other, expectation: "unknown" });
}

// 3) 行为单测：未完赛 + 青年队都必须「快速 + matched:false」（零外网请求）。
const checks = [];
const leaguesByDate = new Map();
for (const date of requestedDates) {
  try {
    const payload = await fetchJson(`${API_ORIGIN}${API_PATH}?date=${date}`);
    leaguesByDate.set(date, payload.leagues ?? []);
  } catch {
    /* 已在上一步告警，这里忽略 */
  }
}
const unfinished = pickUnfinishedFixture(leaguesByDate, requestedDates);

if (unfinished) {
  const startedAt = performance.now();
  const result = await getMatchHighlights(
    makeQuery(unfinished, { finished: false }),
  );
  const elapsed = performance.now() - startedAt;
  checks.push({
    name: "finish=false 零外网快速拒绝",
    pass: result.matched === false && elapsed < 150,
    detail: `matched=${result.matched} ${elapsed.toFixed(1)}ms（${unfinished.home} vs ${unfinished.away}）`,
  });
} else {
  checks.push({
    name: "finish=false 零外网快速拒绝",
    pass: true,
    skipped: true,
    detail: "生产 API 没有未完赛场次，跳过",
  });
}

{
  const startedAt = performance.now();
  const result = await getMatchHighlights({
    matchId: "probe-youth-1",
    homeName: "Galatasaray U19",
    awayName: "Aston Villa U19",
    utcTime: `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}T12:00:00.000Z`,
    finished: true,
    leagueName: "UEFA Youth League",
  });
  const elapsed = performance.now() - startedAt;
  checks.push({
    name: "青年队不匹配一线队视频",
    pass: result.matched === false && elapsed < 150,
    detail: `matched=${result.matched} ${elapsed.toFixed(1)}ms`,
  });
}

// 4) 逐场调用 getMatchHighlights（第一场会真实拉一次 hoofoot 列表页）。
console.log(line());
let probes = 0;
for (const { fixture, expectation } of targets) {
  probes += 1;
  const query = makeQuery(fixture);
  const startedAt = performance.now();
  const result = await getMatchHighlights(query);
  const elapsed = performance.now() - startedAt;

  // 立刻再查一次（应命中 SQLite 缓存，毫秒级返回），顺便验证缓存读写。
  const cachedStartedAt = performance.now();
  const cached = await getMatchHighlights(query);
  const cachedElapsed = performance.now() - cachedStartedAt;

  console.log(
    `[${probes}] ${fixture.id}  ${fixture.home} vs ${fixture.away}  (${fixture.league ?? "?"}, ${fixture.utcTime ?? "?"})`,
  );
  console.log(
    `    期望=${expectation.padEnd(8)} matched=${pad(result.matched, 5)} 首次 ${elapsed.toFixed(1)}ms  缓存复查 ${cachedElapsed.toFixed(1)}ms`,
  );
  console.log(`    title      = ${result.title ?? "-"}`);
  console.log(`    pageUrl    = ${result.pageUrl ?? "-"}`);
  console.log(
    `    embedUrl   = ${result.embedUrl ?? "(undefined) — hoofoot 播放器 X-Frame-Options: SAMEORIGIN，不可跨域内嵌"}`,
  );
  console.log(`    thumbnail  = ${result.thumbnailUrl ?? "-"}`);
  console.log(`    source     = ${result.source}`);

  if (expectation === "video") {
    checks.push({
      name: `视频场次命中 ${fixture.id}`,
      pass:
        result.matched === true &&
        typeof result.pageUrl === "string" &&
        result.pageUrl.startsWith("https://hoofoot.net/full-matches/") &&
        result.embedUrl === undefined,
      detail: `matched=${result.matched} pageUrl=${result.pageUrl ?? "-"}`,
    });
    checks.push({
      name: `视频场次缓存复查 ${fixture.id}`,
      pass: cachedElapsed < 100 && JSON.stringify(cached) === JSON.stringify(result),
      detail: `复查 ${cachedElapsed.toFixed(1)}ms，结果一致`,
    });
  } else if (expectation === "no-video") {
    checks.push({
      name: `无视频场次不匹配 ${fixture.id}`,
      pass: result.matched === false,
      detail: `matched=${result.matched}（hoofoot 页面只有 View Details）`,
    });
  }
  console.log(line());
}

// 5) 汇总。
const rows = (() => {
  try {
    return countMatchHighlights();
  } catch (error) {
    return `读取失败：${error.message}`;
  }
})();

const failed = checks.filter((check) => check.pass === false);
console.log("检查项：");
for (const check of checks) {
  const mark = check.pass === false ? "❌ FAIL" : check.skipped ? "⚠️ SKIP" : "✅ PASS";
  console.log(`  ${mark}  ${check.name} — ${check.detail}`);
}
console.log(line());
console.log(`match_highlights 缓存行数 = ${rows}`);
console.log(`探针 DB 文件：${DB_PATH}`);
console.log(
  failed.length === 0
    ? `✅ 全部通过（${checks.length} 项）`
    : `❌ ${failed.length}/${checks.length} 项失败`,
);
process.exit(failed.length === 0 ? 0 : 1);
