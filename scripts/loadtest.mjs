#!/usr/bin/env node
/**
 * 压测脚本 —— 验证「500 人同时在线时，上游请求速率是否仍在安全线内」。
 *
 * 用法：
 *   node scripts/loadtest.mjs --base=https://kantai.bwin369.fun --users=100 --seconds=30
 *   node scripts/loadtest.mjs --base=http://127.0.0.1:3100 --users=300 --seconds=60 --think=500
 *
 * 参数：
 *   --base       站点根地址（默认线上）
 *   --users      并发「用户」数（默认 50）
 *   --seconds    持续秒数（默认 20）
 *   --think      每次请求间的思考时间 ms（默认 800）
 *   --match      指定比赛 id（可多个，逗号分隔），默认自动从首页 HTML 里提取
 *   --json       只输出 JSON（便于脚本消费）
 *
 * 输出：状态码分布、RPS、延迟分位、上游取数速率（读过 /api/health/upstream 的
 * allowed 差值）、以及被限流/走快照的比例。判定线：上游 req/s ≤ 3。
 */

import process from "node:process";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([\w-]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? "1"] : [a, "1"];
  }),
);

const BASE = (args.base ?? "https://kantai.bwin369.fun").replace(/\/+$/, "");
const USERS = Number(args.users ?? 50);
const SECONDS = Number(args.seconds ?? 20);
const THINK = Number(args.think ?? 800);
const ONLY_JSON = args.json === "1";

function cnDate(offsetDays = 0) {
  const d = new Date(Date.now() + 8 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

async function health() {
  try {
    const res = await fetch(`${BASE}/api/health/upstream`, {
      headers: { "Cache-Control": "no-cache" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.guard ?? null;
  } catch {
    return null;
  }
}

async function pickMatchIds() {
  const given = args.match ? String(args.match).split(",").filter(Boolean) : [];
  if (given.length) return given;
  const ids = [];
  for (const date of [cnDate(0), cnDate(-1), cnDate(1)]) {
    try {
      const res = await fetch(`${BASE}/api/fm/data/matches?date=${date}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const walk = (node) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) return node.forEach(walk);
        const id = node.id;
        if (typeof id === "number" && node.home && node.away) ids.push(String(id));
        for (const v of Object.values(node)) if (v && typeof v === "object") walk(v);
      };
      walk(data);
    } catch {
      /* 单个日期失败就跳过 */
    }
    if (ids.length >= 6) break;
  }
  return [...new Set(ids)].slice(0, 6);
}

function buildPool(matchIds) {
  const pool = [
    "/",
    "/leagues/47/overview",
    "/leagues/87/overview",
    "/leagues/47/stats",
    "/leagues/47/fixtures",
    "/teams/9825/overview",
    "/news",
    "/transfers",
    "/all-leagues",
  ];
  for (const id of matchIds) pool.push(`/match/${id}`, `/match/${id}/lineups`, `/match/${id}/stats`);
  return pool;
}

async function main() {
  const before = await health();
  const matchIds = await pickMatchIds();
  const pool = buildPool(matchIds);
  if (!ONLY_JSON) {
    console.log(
      `loadtest: base=${BASE} users=${USERS} seconds=${SECONDS} think=${THINK}ms matches=${matchIds.length ? matchIds.join(",") : "none"}`,
    );
    console.log(`pool: ${pool.length} urls`);
  }

  const statuses = new Map();
  const latencies = [];
  const failures = new Map();
  const stopAt = Date.now() + SECONDS * 1000;
  let nextUrl = 0;

  async function hit(userIndex) {
    const url = pool[(userIndex * 7 + nextUrl++) % pool.length];
    const t0 = performance.now();
    try {
      const res = await fetch(`${BASE}${url}`, {
        redirect: "follow",
        signal: AbortSignal.timeout(30000),
        headers: {
          "User-Agent": "onefootball-loadtest/1.0",
          "Accept-Language": "zh-CN,zh;q=0.9",
        },
      });
      // 必须把 body 读完，否则连接不会释放，压测数值会失真
      const body = await res.text();
      const ms = performance.now() - t0;
      latencies.push(ms);
      const key = `${url.split("?")[0]} ${res.status}`;
      statuses.set(key, (statuses.get(key) ?? 0) + 1);
      if (!res.ok) failures.set(`${res.status} ${url}`, (failures.get(`${res.status} ${url}`) ?? 0) + 1);
      return body.length;
    } catch (err) {
      latencies.push(performance.now() - t0);
      const key = `${url} ERR`;
      statuses.set(key, (statuses.get(key) ?? 0) + 1);
      failures.set(`${key}: ${err.name}`, (failures.get(`${key}: ${err.name}`) ?? 0) + 1);
      return 0;
    }
  }

  async function worker(i) {
    while (Date.now() < stopAt) {
      await hit(i);
      if (THINK > 0) await new Promise((r) => setTimeout(r, THINK * (0.6 + Math.random() * 0.8)));
    }
  }

  const t0 = Date.now();
  await Promise.all(Array.from({ length: USERS }, (_, i) => worker(i)));
  const elapsed = (Date.now() - t0) / 1000;
  const after = await health();

  const sorted = latencies.slice().sort((a, b) => a - b);
  const pct = (p) => sorted.length ? Number(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(1)) : 0;
  const allowedDelta = before && after ? after.allowed - before.allowed : null;
  const upstreamRps = allowedDelta != null ? Number((allowedDelta / elapsed).toFixed(2)) : null;

  const report = {
    base: BASE,
    users: USERS,
    seconds: Number(elapsed.toFixed(1)),
    requests: latencies.length,
    rps: Number((latencies.length / elapsed).toFixed(2)),
    latencyMs: { p50: pct(0.5), p90: pct(0.9), p95: pct(0.95), p99: pct(0.99), max: pct(1) },
    statuses: Object.fromEntries([...statuses.entries()].sort((a, b) => b[1] - a[1])),
    failures: [...failures.entries()].slice(0, 10),
    upstream: {
      allowedDelta,
      upstreamRps,
      denied: before && after ? after.denied - before.denied : null,
      coalesced: before && after ? after.coalesced - before.coalesced : null,
      snapshots: before && after ? after.snapshots - before.snapshots : null,
      tokensAfter: after?.tokens ?? null,
      verdict: upstreamRps == null ? "unknown" : upstreamRps <= 3 ? "SAFE(<=3/s)" : "TOO_HOT(>3/s)",
    },
  };

  if (ONLY_JSON) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log("");
    console.log(`requests   : ${report.requests} in ${report.seconds}s  (${report.rps} req/s)`);
    console.log(`latency    : p50 ${report.latencyMs.p50}ms  p90 ${report.latencyMs.p90}ms  p95 ${report.latencyMs.p95}ms  p99 ${report.latencyMs.p99}ms  max ${report.latencyMs.max}ms`);
    console.log(`statuses   : ${Object.entries(report.statuses).map(([k, v]) => `${k}×${v}`).join(", ")}`);
    if (report.failures.length) console.log(`failures   : ${report.failures.map(([k, v]) => `${k}×${v}`).join(" | ")}`);
    console.log(`upstream   : allowed +${report.upstream.allowedDelta ?? "?"} (${report.upstream.upstreamRps ?? "?"} req/s)  denied +${report.upstream.denied ?? "?"}  coalesced +${report.upstream.coalesced ?? "?"}  snapshots +${report.upstream.snapshots ?? "?"}  tokens ${report.upstream.tokensAfter ?? "?"}`);
    console.log(`verdict    : ${report.upstream.verdict}`);
  }
}

main().catch((err) => {
  console.error("loadtest failed:", err);
  process.exit(1);
});
