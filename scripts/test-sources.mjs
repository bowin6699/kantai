#!/usr/bin/env node
/**
 * 备用数据源适配器实测脚本（真实网络，2026-11）。
 *
 * 覆盖本轮新增的两个 lib 适配器：
 *   A. lib/sources/weather.ts —— wttr.in Manchester 的实况温度 + 中文描述（+ 缓存/空城市降级）
 *   B. lib/sources/heatmap.ts —— fotmob 热区转发接口：players 数量、template viewBox、
 *      extractSvgInner 对完整 SVG 与 players 内部片段的解析、非法 id 直接 null
 *
 * 用法：
 *   node scripts/test-sources.mjs            # 先从本地库挑一场已完赛的五大联赛比赛，失败再用内置样例
 *   node scripts/test-sources.mjs 5795512    # 指定 fotmob matchId
 *
 * 实现说明：两个适配器都是自包含 TS（只 import 自己），Node 24 原生类型擦除可直接
 * import `.ts`，不需要 tsx / ts-node，也不新增依赖。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getWeatherByCity } from "../lib/sources/weather.ts";
import { getMatchHeatmaps, extractSvgInner } from "../lib/sources/heatmap.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WEATHER_CITY = "Manchester";
/** 内置兜底样例：2026-11-08 的五大联赛完赛比赛（均可拉到热区）。 */
const FALLBACK_IDS = [5795512, 5795510, 5795506, 5795507, 5795514];

const ok = (msg) => console.log(`  ✅ ${msg}`);
const bad = (msg) => console.log(`  ❌ ${msg}`);

/* ------------------------- 候选取自本地 SQLite 镜像 ------------------------- */

async function dbFinishedMatchIds() {
  try {
    const dbPath = path.join(repoRoot, ".data", "onefootball.db");
    if (!fs.existsSync(dbPath)) return [];
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const rows = db
        .prepare(
          `SELECT id FROM matches
            WHERE status = 'FT' AND league_id IN (47, 53, 54, 55, 87, 42)
            ORDER BY utc_time DESC LIMIT 6`,
        )
        .all();
      return rows.map((r) => Number(r.id)).filter((n) => Number.isInteger(n) && n > 0);
    } finally {
      db.close();
    }
  } catch (err) {
    console.log(`  （本地库查询不可用，用内置样例 id：${err instanceof Error ? err.message : err}）`);
    return [];
  }
}

/* ----------------------------- A. 天气备用源 ----------------------------- */

async function testWeather() {
  console.log(`\n== A. 天气备用源 wttr.in（${WEATHER_CITY}）==`);
  const w = await getWeatherByCity(WEATHER_CITY);
  if (!w) {
    bad("getWeatherByCity 返回 null（wttr.in 不可用）");
    return false;
  }

  console.log(
    `  实测：temperature=${w.temperature} description=${JSON.stringify(w.description)} ` +
      `humidity=${w.humidity}% wind=${w.windKmph}km/h ${w.windDir} provider=${w.provider} apiUsed=${w.apiUsed}`,
  );

  let pass = true;
  const check = (cond, msg) => {
    if (cond) ok(msg);
    else {
      bad(msg);
      pass = false;
    }
  };

  check(Number.isFinite(w.temperature) && w.temperature > -80 && w.temperature < 60, `温度是合理数字（${w.temperature}°C）`);
  check(/[\u4e00-\u9fff]/.test(w.description), `描述已中文化（${w.description}）`);
  check(Number.isInteger(w.humidity) && w.humidity >= 0 && w.humidity <= 100, `湿度 0–100（${w.humidity}）`);
  check(Number.isFinite(w.windKmph) && w.windKmph >= 0, `风速非负（${w.windKmph}）`);
  check(w.provider === "wttr.in" && w.apiUsed === "forecast", "provider/apiUsed 字面量符合类型");

  // 缓存：30 分钟内第二次调用应直接命中（同一对象引用）。
  const again = await getWeatherByCity(WEATHER_CITY);
  check(again === w, "30 分钟内存缓存命中（第二次调用返回同一对象）");
  // 空城市名不发请求，直接 null。
  check((await getWeatherByCity("")) === null, "空城市名直接返回 null（不发请求）");
  return pass;
}

/* ----------------------------- B. 热区适配器 ----------------------------- */

async function fetchRawTemplate(matchId) {
  // 适配器按规格只回 players/updated；这里额外取一次原始响应验证 template 结构。
  const target = `https://pub.fotmob.com/prod/db/api/heatmap/match/${matchId}`;
  const url = `https://www.fotmob.com/api/data/heatmap/match/${matchId}/heatmaps?heatmapUrl=${encodeURIComponent(target)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Referer: "https://www.fotmob.com/", Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return typeof json.template === "string" ? json.template : null;
}

async function testHeatmap() {
  console.log("\n== B. 热区 SVG 适配器（fotmob 转发接口）==");

  // 非法 id（负数 = ESPN 备用源 id）必须不发请求直接 null。
  if ((await getMatchHeatmaps(-401928518)) !== null) bad("负数 matchId 应返回 null");
  else ok("负数 matchId（ESPN 备用源 id）直接返回 null");
  if ((await getMatchHeatmaps(0)) !== null) bad("0 应返回 null");
  else ok("0 直接返回 null");
  if ((await getMatchHeatmaps("abc")) !== null) bad("非数字字符串应返回 null");
  else ok("非数字字符串直接返回 null");

  const explicit = process.argv[2];
  const candidates = explicit
    ? [Number(explicit)].filter((n) => Number.isInteger(n) && n > 0)
    : [...new Set([...(await dbFinishedMatchIds()), ...FALLBACK_IDS])];
  if (candidates.length === 0) {
    bad(`matchId 参数非法：${explicit}`);
    return false;
  }

  let data = null;
  let usedId = null;
  for (const id of candidates.slice(0, 8)) {
    console.log(`  尝试 matchId=${id} …`);
    const h = await getMatchHeatmaps(id);
    if (h && Object.keys(h.players).length > 0) {
      data = h;
      usedId = id;
      break;
    }
  }
  if (!data) {
    bad(`候选 matchId 均未取到 players：${candidates.slice(0, 8).join(", ")}`);
    return false;
  }

  const playerIds = Object.keys(data.players);
  console.log(`  实测 matchId=${usedId} players=${playerIds.length} updated=${JSON.stringify(data.updated)}`);
  console.log(`  player id 样例：${playerIds.slice(0, 3).join(", ")} …`);

  let pass = true;
  const check = (cond, msg) => {
    if (cond) ok(msg);
    else {
      bad(msg);
      pass = false;
    }
  };
  check(playerIds.length > 0, `players 数量 > 0（${playerIds.length}）`);
  check(typeof data.players[playerIds[0]] === "string", "players 值是 SVG 字符串");

  // 缓存：10 分钟内第二次调用应命中（同一对象引用）。
  const again = await getMatchHeatmaps(usedId);
  check(again === data, "10 分钟内存缓存命中（第二次调用返回同一对象）");

  // 真实 template 的 viewBox（上游是 105 × 68 球场坐标系）。
  let template = null;
  try {
    template = await fetchRawTemplate(usedId);
  } catch (err) {
    console.log(`  （原始 template 取回失败：${err instanceof Error ? err.message : err}）`);
  }
  const parsedTemplate = template ? extractSvgInner(template) : null;
  if (parsedTemplate) {
    console.log(
      `  template：viewBox=${JSON.stringify(parsedTemplate.viewBox)} inner=${parsedTemplate.inner.length} 字符，` +
        `含球员圆圈占位符={{circles__placeholder}}：${parsedTemplate.inner.includes("{{circles__placeholder}}")}`,
    );
    check(parsedTemplate.viewBox === "0 0 105 68", `template viewBox = 0 0 105 68（实际 ${parsedTemplate.viewBox}）`);
  } else {
    bad("extractSvgInner(template) 返回 null");
    pass = false;
  }

  // 关键事实：players 的值只有内部片段（没有 <svg> 外壳），extractSvgInner 也兼容。
  const sample = extractSvgInner(data.players[playerIds[0]]);
  console.log(
    `  player 片段：extractSvgInner 兼容=${sample !== null} viewBox=${JSON.stringify(sample?.viewBox ?? null)} ` +
      `inner=${sample?.inner.length ?? 0} 字符`,
  );
  check(sample !== null && sample.viewBox === "" && sample.inner.includes("<circle"), "players 片段（无 <svg> 外壳）可解析");
  check(extractSvgInner("") === null, "空串 extractSvgInner 返回 null");
  return pass;
}

/* -------------------------------- 入口 -------------------------------- */

let passed = true;
try {
  passed = (await testWeather()) && passed;
} catch (err) {
  console.error(`  ❌ 天气实测抛错（适配器不应抛错）：${err instanceof Error ? err.stack : err}`);
  passed = false;
}
try {
  passed = (await testHeatmap()) && passed;
} catch (err) {
  console.error(`  ❌ 热区实测抛错（适配器不应抛错）：${err instanceof Error ? err.stack : err}`);
  passed = false;
}

console.log(`\n${passed ? "✅ SOURCES_TEST_OK" : "❌ SOURCES_TEST_FAILED"}`);
process.exitCode = passed ? 0 : 1;
