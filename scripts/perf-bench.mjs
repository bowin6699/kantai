#!/usr/bin/env node
/**
 * OneFootball performance benchmark — online proxy vs local SQLite vs image cache.
 *
 *   env -u NODE_OPTIONS node scripts/perf-bench.mjs
 *   env -u NODE_OPTIONS node scripts/perf-bench.mjs --quick   # fewer samples, smoke run
 *
 * What it measures
 *   1. /api/fm/* end-to-end (cold = unique `_cb` forces a Next fetch-cache miss,
 *      hot = same URL repeated and served by Next's fetch cache)
 *   2. a direct request to www.fotmob.com with the same headers, so the proxy /
 *      serialization cost can be separated from the upstream RTT
 *   3. local SQLite reads through lib/db.ts (getPlayer/getTeam/stats) plus the
 *      two list queries the UI needs (squad by team, teams by league)
 *   4. /api/img MISS (first download) and HIT (second read of the same URL)
 *   5. hot SSR pages (/players, /teams) as a rendering-order-of-magnitude check
 *
 * Design notes
 *   - No dependencies: global fetch + node:sqlite (via lib/db.ts).
 *   - The dev server is assumed to already run on localhost:3000; this script
 *     never starts or restarts it. Override with PERF_BASE_URL.
 *   - Cold samples use a unique `_cb` query parameter on every request. Nothing
 *     is deleted from .data/img or .data/onefootball.db.
 *   - Upstream hiccups are counted per family (status/timeout) and do not abort
 *     the run. Percentiles are computed from successful samples only.
 *   - The DB layer is loaded from a temporary .mts copy of lib/db.ts so Node's
 *     type stripping does not print MODULE_TYPELESS_PACKAGE_JSON warnings.
 *
 * Prints PERF_BENCH_OK on success (even with partial upstream failures), or
 * PERF_BENCH_FAIL when there is no usable data / the DB cannot be opened.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.PERF_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const QUICK = process.argv.includes("--quick");
const RUN_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const N = {
  cold: QUICK ? 8 : 30,
  hot: QUICK ? 8 : 30,
  direct: QUICK ? 8 : 30,
  bulkCold: QUICK ? 5 : 30,
  bulkHot: QUICK ? 5 : 30,
  db: QUICK ? 20 : 100,
  img: QUICK ? 3 : 10,
  page: QUICK ? 5 : 20,
};

const PLAYER_ID = 2642; // Diego Simeone — endpoint returns a real payload
const TEAM_ID = 7881; // Venezia — 37 players in the local DB
const LEAGUE_ID = 47; // Premier League — 20 teams in the local DB
const MATCH_ID = 5181796; // Turkiye vs Belgium, 2026-11-12
const MATCH_SLUG = "turkiye-vs-belgium";
const IMG_SRC =
  "https://images.fotmob.com/image_resources/logo/teamlogo/7881_small.png";

const STARTED_AT = new Date();
const results = [];
const failures = [];
let fatal = null;

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function percentile(sorted, p) {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[index];
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted.length ? sorted[sorted.length - 1] : Number.NaN,
    min: sorted.length ? sorted[0] : Number.NaN,
  };
}

function addCb(pathWithQuery, token) {
  const sep = pathWithQuery.includes("?") ? "&" : "?";
  return `${pathWithQuery}${sep}_cb=${encodeURIComponent(token)}`;
}

function proxyPath(pathWithQuery) {
  return `${BASE}/api/fm/${pathWithQuery}`;
}

async function timedFetch(url, init = {}) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(30_000),
    });
    const body = await res.arrayBuffer();
    return {
      ok: res.ok,
      status: res.status,
      ms: performance.now() - t0,
      bytes: body.byteLength,
      error: res.ok ? null : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ms: performance.now() - t0,
      bytes: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function timedImage(url) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    const body = await res.arrayBuffer();
    return {
      ok: res.ok,
      status: res.status,
      ms: performance.now() - t0,
      bytes: body.byteLength,
      cache: res.headers.get("x-image-cache"),
      error: res.ok ? null : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ms: performance.now() - t0,
      bytes: 0,
      cache: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function noteWithFailures(note, failures, attempts) {
  const rate = attempts ? ((failures / attempts) * 100).toFixed(1) : "0.0";
  return `${note}；失败 ${failures}/${attempts} (${rate}%)`;
}

function record(label, samples, attempts, note, extra = {}) {
  const s = summarize(samples);
  results.push({
    label,
    samples: s.n,
    p50: s.p50,
    p95: s.p95,
    max: s.max,
    min: s.min,
    note: noteWithFailures(note, attempts - samples.length, attempts),
    ...extra,
  });
  const fail = attempts - samples.length;
  if (fail > 0) failures.push(`${label}: ${fail}/${attempts}`);
  console.error(
    `  ${fail === 0 ? "ok" : "warn"} ${label}: n=${s.n}/${attempts}` +
      (fail ? ` (${fail} failed)` : ""),
  );
}

/* ------------------------------------------------------------------ */
/* HTTP samples                                                        */
/* ------------------------------------------------------------------ */

async function benchProxyCold({ label, pathWithQuery, n, note }) {
  const samples = [];
  let bytes = 0;
  let lastError = null;
  for (let i = 0; i < n; i += 1) {
    const url = proxyPath(
      addCb(pathWithQuery, `perf-${RUN_ID}-cold-${label}-${i}`),
    );
    const r = await timedFetch(url);
    if (r.ok) {
      samples.push(r.ms);
      bytes = r.bytes || bytes;
    } else {
      lastError = r.error;
    }
  }
  record(
    label,
    samples,
    n,
    lastError && samples.length === 0 ? `${note}；末次错误 ${lastError}` : note,
    { bytes },
  );
}

async function benchProxyHot({ label, pathWithQuery, n, note }) {
  const url = proxyPath(addCb(pathWithQuery, `perf-${RUN_ID}-hot-${label}`));
  const samples = [];
  let bytes = 0;
  let lastError = null;

  // Populate the Next fetch cache exactly once; this request is not measured.
  const warm = await timedFetch(url);
  if (warm.ok) {
    bytes = warm.bytes;
  } else {
    lastError = warm.error;
  }

  for (let i = 0; i < n; i += 1) {
    const r = await timedFetch(url);
    if (r.ok) {
      samples.push(r.ms);
      bytes = r.bytes || bytes;
    } else {
      lastError = r.error;
    }
  }
  record(
    label,
    samples,
    n,
    lastError && samples.length === 0 ? `${note}；末次错误 ${lastError}` : note,
    { bytes },
  );
}

const DIRECT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  Referer: "https://www.fotmob.com/",
  "Accept-Language": "en-US,en;q=0.9",
};

/**
 * Interleave cold proxy and direct-upstream requests so both see the same
 * upstream weather. Order alternates (proxy-first / direct-first) to cancel
 * ordering bias. This is the pair used to separate upstream RTT from proxy cost.
 */
async function benchPlayerColdPair({ pathWithQuery, n }) {
  // Warm DNS/TLS/keep-alive for the direct leg; not measured.
  await timedFetch(
    `https://www.fotmob.com/api/${addCb(pathWithQuery, `perf-${RUN_ID}-direct-warm`)}`,
    { headers: DIRECT_HEADERS, cache: "no-store" },
  );

  const proxySamples = [];
  const directSamples = [];
  let proxyBytes = 0;
  let directBytes = 0;
  let proxyError = null;
  let directError = null;

  for (let i = 0; i < n; i += 1) {
    const proxyJob = {
      kind: "proxy",
      url: proxyPath(
        addCb(pathWithQuery, `perf-${RUN_ID}-pair-proxy-${i}`),
      ),
      init: {},
    };
    const directJob = {
      kind: "direct",
      url: `https://www.fotmob.com/api/${addCb(
        pathWithQuery,
        `perf-${RUN_ID}-pair-direct-${i}`,
      )}`,
      init: { headers: DIRECT_HEADERS, cache: "no-store" },
    };
    const order = i % 2 === 0 ? [proxyJob, directJob] : [directJob, proxyJob];

    for (const job of order) {
      const r = await timedFetch(job.url, job.init);
      if (job.kind === "proxy") {
        if (r.ok) {
          proxySamples.push(r.ms);
          proxyBytes = r.bytes || proxyBytes;
        } else {
          proxyError = r.error;
        }
      } else if (r.ok) {
        directSamples.push(r.ms);
        directBytes = r.bytes || directBytes;
      } else {
        directError = r.error;
      }
    }
  }

  record(
    "在线·代理冷 /data/playerData（与直连交替）",
    proxySamples,
    n,
    proxyError && proxySamples.length === 0
      ? `与直连交替；末次错误 ${proxyError}`
      : "唯一 _cb 穿透 Next 缓存；与直连交替采样；17 KB",
    { bytes: proxyBytes },
  );
  record(
    "在线·直连上游 /data/playerData（与代理交替）",
    directSamples,
    n,
    directError && directSamples.length === 0
      ? `与代理交替；末次错误 ${directError}`
      : "绕过 Next；与代理交替采样；17 KB",
    { bytes: directBytes },
  );
}

/* ------------------------------------------------------------------ */
/* images                                                              */
/* ------------------------------------------------------------------ */

async function benchImages() {
  const misses = [];
  const hits = [];
  let missBad = 0;
  let hitBad = 0;
  let missBytes = 0;

  for (let i = 0; i < N.img; i += 1) {
    const target = `${IMG_SRC}?_cb=perf-${RUN_ID}-img-${i}`;
    const url = `${BASE}/api/img?u=${encodeURIComponent(target)}`;

    const first = await timedImage(url);
    if (first.ok && first.cache === "MISS") {
      misses.push(first.ms);
      missBytes = first.bytes || missBytes;
    } else {
      missBad += 1;
    }

    const second = await timedImage(url);
    if (second.ok && second.cache === "HIT") {
      hits.push(second.ms);
    } else {
      hitBad += 1;
    }
  }

  record(
    "图片缓存 MISS（首次下载）",
    misses,
    N.img,
    `同一 CDN 图 + 唯一 query 制造首次；校验失败 ${missBad}；平均 ${(missBytes / 1024).toFixed(1)} KB`,
  );
  record(
    "图片缓存 HIT（二次同 URL）",
    hits,
    N.img,
    `磁盘命中；X-Image-Cache 校验失败 ${hitBad}`,
  );
}

/* ------------------------------------------------------------------ */
/* hot SSR pages                                                       */
/* ------------------------------------------------------------------ */

async function benchPages() {
  for (const [label, pathname] of [
    ["页面 SSR /players/2642（数据已热）", `/players/${PLAYER_ID}`],
    ["页面 SSR /teams/7881（数据已热）", `/teams/${TEAM_ID}`],
  ]) {
    const url = `${BASE}${pathname}`;
    await timedFetch(url); // compile + populate page/fetch caches
    const samples = [];
    let bytes = 0;
    let lastError = null;
    for (let i = 0; i < N.page; i += 1) {
      const r = await timedFetch(url);
      if (r.ok) {
        samples.push(r.ms);
        bytes = r.bytes || bytes;
      } else {
        lastError = r.error;
      }
    }
    record(
      label,
      samples,
      N.page,
      lastError && samples.length === 0 ? `末次错误 ${lastError}` : "SSR 总耗时（不含浏览器解析）",
      { bytes },
    );
  }
}

/* ------------------------------------------------------------------ */
/* SQLite                                                              */
/* ------------------------------------------------------------------ */

async function benchDb() {
  const dbPath = path.join(repoRoot, ".data", "onefootball.db");
  if (!fs.existsSync(dbPath)) {
    throw new Error(`local DB not found: ${dbPath}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "onefootball-perf-"));
  const dbMirror = path.join(tmpDir, "db.mts");
  fs.writeFileSync(dbMirror, fs.readFileSync(path.join(repoRoot, "lib", "db.ts"), "utf8"));

  process.env.ONEFOOTBALL_DB = dbPath;
  process.chdir(repoRoot);

  /** @type {typeof import("../lib/db.ts")} */
  let db;
  try {
    db = await import(pathToFileURL(dbMirror).href);
    db.initDb();
    const conn = db.getDb();

    const teamPick = conn
      .prepare(
        "SELECT team_id, COUNT(*) AS n FROM players WHERE team_id IS NOT NULL GROUP BY team_id ORDER BY n DESC LIMIT 1",
      )
      .get();
    const leaguePick = conn
      .prepare(
        "SELECT league_id, COUNT(*) AS n FROM teams WHERE league_id IS NOT NULL GROUP BY league_id ORDER BY n DESC LIMIT 1",
      )
      .get();
    const playerPick = conn
      .prepare("SELECT id FROM players WHERE team_id = ? ORDER BY id LIMIT 1")
      .get(teamPick.team_id);

    if (!teamPick || !leaguePick || !playerPick) {
      throw new Error("local DB has no usable players/teams/leagues rows");
    }

    const rosterStmt = conn.prepare("SELECT * FROM players WHERE team_id = ?");
    const leagueTeamsStmt = conn.prepare("SELECT * FROM teams WHERE league_id = ?");

    const dbStats = db.stats();
    const teamName = conn.prepare("SELECT name FROM teams WHERE id = ?").get(teamPick.team_id);
    const leagueName = conn.prepare("SELECT name FROM leagues WHERE id = ?").get(leaguePick.league_id);

    console.error(
      `  db fixture: player=${playerPick.id}, team=${teamPick.team_id} ` +
        `(${teamName?.name}, ${teamPick.n} players), league=${leaguePick.league_id} ` +
        `(${leagueName?.name}, ${leaguePick.n} teams)`,
    );
    console.error(
      `  db size: teams=${dbStats.teams}, players=${dbStats.players}, ` +
        `leagues=${dbStats.leagues}, matches=${dbStats.matches}`,
    );

    const cases = [
      {
        label: "SQLite 点查 getPlayer(id)",
        call: () => db.getPlayer(playerPick.id),
        validate: (row) => row && row.id === playerPick.id,
        note: `id=${playerPick.id}；同一连接、语句已预编译`,
      },
      {
        label: "SQLite 点查 getTeam(id)",
        call: () => db.getTeam(teamPick.team_id),
        validate: (row) => row && row.id === teamPick.team_id,
        note: `id=${teamPick.team_id}`,
      },
      {
        label: "SQLite 阵容 SELECT players WHERE team_id",
        call: () => rosterStmt.all(teamPick.team_id),
        validate: (rows) => Array.isArray(rows) && rows.length === teamPick.n,
        note: `team_id=${teamPick.team_id}，${teamPick.n} 行`,
        rows: teamPick.n,
      },
      {
        label: "SQLite 联赛球队 SELECT teams WHERE league_id",
        call: () => leagueTeamsStmt.all(leaguePick.league_id),
        validate: (rows) => Array.isArray(rows) && rows.length === leaguePick.n,
        note: `league_id=${leaguePick.league_id}，${leaguePick.n} 行`,
        rows: leaguePick.n,
      },
      {
        label: "SQLite 计数 stats()",
        call: () => db.stats(),
        validate: (row) => row && typeof row.players === "number",
        note: "5 个 COUNT(*) 子查询",
      },
    ];

    for (const item of cases) {
      for (let i = 0; i < 10; i += 1) item.call(); // warm the statement cache
      const samples = [];
      let lastError = null;
      for (let i = 0; i < N.db; i += 1) {
        const t0 = performance.now();
        let value;
        try {
          value = item.call();
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
          continue;
        }
        const ms = performance.now() - t0;
        if (item.validate(value)) {
          samples.push(ms);
        } else {
          lastError = "unexpected row shape";
        }
      }
      record(
        item.label,
        samples,
        N.db,
        lastError && samples.length === 0 ? `末次错误 ${lastError}` : item.note,
        { rows: item.rows ?? 1, bytes: 0 },
      );
    }
  } finally {
    try {
      db?.closeDb();
    } catch {
      /* ignore cleanup failure */
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------ */
/* table rendering                                                     */
/* ------------------------------------------------------------------ */

function displayWidth(value) {
  let width = 0;
  for (const ch of String(value)) {
    width += /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(
      ch,
    )
      ? 2
      : 1;
  }
  return width;
}

function padRight(value, width) {
  return String(value) + " ".repeat(Math.max(0, width - displayWidth(value)));
}

function padLeft(value, width) {
  return " ".repeat(Math.max(0, width - displayWidth(value))) + String(value);
}

function fmtMs(value) {
  if (!Number.isFinite(value)) return "—";
  if (value < 1) return value.toFixed(3);
  if (value < 100) return value.toFixed(2);
  return value.toFixed(1);
}

function fmtBytes(bytes) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function printTable() {
  const headers = ["层级", "样本数", "p50 (ms)", "p95 (ms)", "max (ms)", "备注"];
  const rows = results.map((r) => [
    r.label,
    String(r.samples),
    fmtMs(r.p50),
    fmtMs(r.p95),
    fmtMs(r.max),
    `${r.note}${r.bytes ? `；${fmtBytes(r.bytes)}` : ""}`,
  ]);
  const widths = headers.map((h, i) =>
    Math.max(displayWidth(h), ...rows.map((row) => displayWidth(row[i]))),
  );
  const lines = [];
  lines.push(headers.map((h, i) => padRight(h, widths[i])).join("  "));
  lines.push(widths.map((w) => "-".repeat(w)).join("  "));
  for (const row of rows) {
    lines.push(
      row
        .map((cell, i) =>
          i >= 1 && i <= 4 ? padLeft(cell, widths[i]) : padRight(cell, widths[i]),
        )
        .join("  "),
    );
  }
  console.log(lines.join("\n"));
}

function findResult(prefix) {
  return results.find((r) => r.label.startsWith(prefix));
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */

console.log("OneFootball perf bench");
console.log(`base: ${BASE}`);
console.log(`node: ${process.version}  cwd: ${repoRoot}`);
console.log(`started: ${STARTED_AT.toISOString()} (${STARTED_AT.toLocaleString("zh-CN", { hour12: false })} local)`);
if (QUICK) console.log("mode: --quick (fewer samples; not for the report table)");
console.log("");

try {
  console.error("[1/4] local SQLite …");
  await benchDb();

  console.error("[2/4] online proxy (cold / hot) + direct upstream …");
  await benchPlayerColdPair({
    pathWithQuery: `data/playerData?id=${PLAYER_ID}`,
    n: N.cold,
  });
  await benchProxyHot({
    label: "在线·代理热 /data/playerData",
    pathWithQuery: `data/playerData?id=${PLAYER_ID}`,
    n: N.hot,
    note: "同一 URL 连打；Next fetch 缓存命中；17 KB",
  });

  await benchProxyCold({
    label: "在线·代理冷 /data/teams",
    pathWithQuery: `data/teams?id=${TEAM_ID}`,
    n: N.bulkCold,
    note: "586 KB 大 payload",
  });
  await benchProxyHot({
    label: "在线·代理热 /data/teams",
    pathWithQuery: `data/teams?id=${TEAM_ID}`,
    n: N.bulkHot,
    note: "586 KB；Next fetch 缓存命中",
  });

  await benchProxyCold({
    label: "在线·代理冷 /data/leagues",
    pathWithQuery: `data/leagues?id=${LEAGUE_ID}`,
    n: N.bulkCold,
    note: "844 KB 大 payload",
  });
  await benchProxyHot({
    label: "在线·代理热 /data/leagues",
    pathWithQuery: `data/leagues?id=${LEAGUE_ID}`,
    n: N.bulkHot,
    note: "844 KB；Next fetch 缓存命中",
  });

  await benchProxyCold({
    label: "在线·代理冷 /data/matchDetails",
    pathWithQuery: `data/matchDetails?matchId=${MATCH_ID}&slug=${MATCH_SLUG}`,
    n: N.bulkCold,
    note: "带 slug；29 KB",
  });
  await benchProxyHot({
    label: "在线·代理热 /data/matchDetails",
    pathWithQuery: `data/matchDetails?matchId=${MATCH_ID}&slug=${MATCH_SLUG}`,
    n: N.bulkHot,
    note: "带 slug；29 KB；Next fetch 缓存命中",
  });

  await benchProxyCold({
    label: "在线·代理冷 /data/matches",
    pathWithQuery: "data/matches?date=20261112",
    n: N.bulkCold,
    note: "当日赛程列表；33 KB",
  });
  await benchProxyHot({
    label: "在线·代理热 /data/matches",
    pathWithQuery: "data/matches?date=20261112",
    n: N.bulkHot,
    note: "当日赛程列表；33 KB；Next fetch 缓存命中",
  });

  console.error("[3/4] image cache (MISS / HIT) …");
  await benchImages();

  console.error("[4/4] hot SSR pages …");
  await benchPages();
} catch (err) {
  fatal = err instanceof Error ? err.stack ?? err.message : String(err);
}

const ENDED_AT = new Date();
console.log("");
printTable();
console.log("");

const proxyCold = findResult("在线·代理冷 /data/playerData");
const proxyHot = findResult("在线·代理热 /data/playerData");
const direct = findResult("在线·直连上游 /data/playerData");
const playerPage = findResult("页面 SSR /players");
const teamPage = findResult("页面 SSR /teams");
const dbPlayer = findResult("SQLite 点查 getPlayer");
const teamsHot = findResult("在线·代理热 /data/teams");
const leaguesHot = findResult("在线·代理热 /data/leagues");

const hasP50 = (result) => Boolean(result) && Number.isFinite(result.p50);

if (hasP50(proxyCold) && hasP50(proxyHot)) {
  const saved = proxyCold.p50 - proxyHot.p50;
  const pct = proxyCold.p50 > 0 ? (saved / proxyCold.p50) * 100 : 0;
  console.log(
    `Next 缓存：cold p50 ${fmtMs(proxyCold.p50)} ms → hot p50 ${fmtMs(proxyHot.p50)} ms，` +
      `省 ${fmtMs(saved)} ms（${pct.toFixed(1)}%）`,
  );
}
if (hasP50(proxyCold) && hasP50(direct)) {
  const delta = proxyCold.p50 - direct.p50;
  console.log(
    `代理 vs 直连冷请求 p50 差：${fmtMs(proxyCold.p50)} − ${fmtMs(direct.p50)} = ` +
      `${delta >= 0 ? "+" : "-"}${fmtMs(Math.abs(delta))} ms` +
      "（方向随上游波动，差值不等于代理成本）",
  );
}
if (hasP50(proxyHot) && hasP50(teamsHot) && hasP50(leaguesHot)) {
  console.log(
    `代理自身（热路由，含缓存查找 + 读 body）p50：playerData ${fmtMs(proxyHot.p50)} ms / ` +
      `teams ${fmtMs(teamsHot.p50)} ms / leagues ${fmtMs(leaguesHot.p50)} ms` +
      "；冷请求里这部分只占个位数百分比",
  );
}
if (hasP50(playerPage) && hasP50(proxyHot)) {
  console.log(
    `渲染量级：/players SSR p50 ${fmtMs(playerPage.p50)} ms − playerData hot p50 ${fmtMs(proxyHot.p50)} ms = ` +
      `${fmtMs(playerPage.p50 - proxyHot.p50)} ms（SSR 组件 + DB ingest，未计浏览器解析）`,
  );
}
if (hasP50(teamPage) && hasP50(teamsHot)) {
  console.log(
    `渲染量级：/teams SSR p50 ${fmtMs(teamPage.p50)} ms − teams hot p50 ` +
      `${fmtMs(teamsHot.p50)} ms = ` +
      `${fmtMs(teamPage.p50 - teamsHot.p50)} ms`,
  );
}
if (hasP50(dbPlayer) && hasP50(proxyCold) && dbPlayer.p50 > 0) {
  const ratio = proxyCold.p50 / dbPlayer.p50;
  console.log(
    `本地 vs 在线点查：SQLite p50 ${fmtMs(dbPlayer.p50)} ms vs 代理冷 p50 ${fmtMs(proxyCold.p50)} ms` +
      `（约 ${Math.round(ratio)}×）`,
  );
}
console.log(`finished: ${ENDED_AT.toISOString()}（耗时 ${((ENDED_AT - STARTED_AT) / 1000).toFixed(1)} s）`);
if (failures.length) {
  console.log(`失败样本汇总：${failures.join("; ")}`);
} else {
  console.log("失败样本汇总：无");
}

const directSuccess = results
  .filter((r) => r.label.startsWith("在线·直连"))
  .reduce((sum, r) => sum + r.samples, 0);
const localServerSuccess = results
  .filter(
    (r) =>
      r.label.startsWith("在线·代理") ||
      r.label.startsWith("图片缓存") ||
      r.label.startsWith("页面 SSR"),
  )
  .reduce((sum, r) => sum + r.samples, 0);

if (fatal) {
  console.error("");
  console.error("PERF_BENCH_FAIL");
  console.error(fatal);
  process.exitCode = 1;
} else if (localServerSuccess === 0) {
  console.error("");
  console.error(
    `PERF_BENCH_FAIL: dev server ${BASE} returned no successful proxy/image/page sample` +
      (directSuccess > 0 ? "（直连上游可用，说明是本地服务/路由问题）" : ""),
  );
  process.exitCode = 1;
} else {
  console.log("PERF_BENCH_OK");
}
