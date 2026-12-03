#!/usr/bin/env node
/**
 * `lib/hotTeams.ts` Round 41-B「热门球队每日摘要预热」单测。
 *
 * 覆盖：
 *   ① `FM_PREWARM=0` → `disabled:true` 全零统计，且一次请求都不发；
 *   ② 正常预热两队 → teams/checked/missing/translated/wrote 计数正确、写库 model=stub；
 *   ③ 第二次预热（缓存全命中）→ missing/translated/wrote 全 0、不再写库；
 *   ④ 部分缓存命中 → 只补缺失的 1 段（校验 summaryId 对齐，不重复翻）；
 *   ⑤ 单队 fetch 抛错 / 非 2xx → failed+1、其余队照常、函数不抛错；
 *   ⑥ 200 空 payload（未知 id）→ teams+1 但 checked=0、不计失败；
 *   ⑦ 摘要去重 + 空白过滤 + 每队最多 3 段；
 *   ⑧ 写库失败 → 译文仍计入 translated、wrote=0，且不抛错（wrote 的独立语义）；
 *   ⑨ 预算耗尽 → 不再领新队，返回已处理统计；
 *   ⑩ `HOT_TEAM_IDS` 契约：必须包含 Round 41 约定的热门球队、id 唯一且为正整数。
 *
 * 运行：`node --experimental-strip-types scripts/test-hot-teams.mjs`
 *
 * 说明：
 * - 用 `node:module` 的 registerHooks 把 `server-only`、`./db` 打桩，让 `lib/translate.ts`
 *   在纯 Node 下加载；DB 用内存 Map，`TRANSLATE_STUB=1` 让翻译走 `[zh] …` 占位并写缓存；
 * - `globalThis.fetch` 只认球队接口，其它 URL 直接炸（证明测试真的没出网）；
 * - `FM_XMAS=0` 关掉签名头，避免 `signedHeaders()` 为了常量出网（签名本身由
 *   `scripts/test-xmas.mjs` 覆盖）。
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

/** Node ESM 不补全扩展名，而源码用的是 TS 风格 `./fotmob`；这里兜底成 `.ts`。 */
function withTsExtension(specifier) {
  if (!specifier.startsWith(".")) return null;
  if (/\.[cm]?[jt]sx?$/.test(specifier)) return null;
  return `${specifier}.ts`;
}

/** `lib/db.ts` 的内存替身：news_zh 一张表 + 可注入的写失败。 */
const DB_STUB = `
const g = globalThis;
g.__NEWS_ZH = new Map();
g.__NEWS_ZH_WRITES = [];
g.__FAIL_WRITES = false;
export function getNewsZh(ids) {
  const out = new Map();
  for (const id of ids) {
    const row = g.__NEWS_ZH.get(id);
    if (row) out.set(id, row);
  }
  return out;
}
export function transaction(fn) { return fn(); }
export function upsertNewsZh(row) {
  if (g.__FAIL_WRITES) throw new Error("injected write failure");
  g.__NEWS_ZH.set(row.id, { ...row });
  g.__NEWS_ZH_WRITES.push({ ...row });
}
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "stub:server-only", shortCircuit: true };
    if (specifier === "./db" && context.parentURL?.includes("translate.ts")) {
      return { url: "stub:db", shortCircuit: true };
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
    if (url === "stub:server-only") {
      return { format: "module", source: "", shortCircuit: true };
    }
    if (url === "stub:db") {
      return { format: "module", source: DB_STUB, shortCircuit: true };
    }
    // 源码里 `import generated from "./zhNames.generated.json"` 没有 import attribute，
    // Node 需要显式按 json 模块交付，否则 ERR_IMPORT_ATTRIBUTE_MISSING。
    if (url.endsWith(".json")) {
      return {
        format: "json",
        source: readFileSync(fileURLToPath(url), "utf8"),
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

// 环境必须在动态 import 之前设好：翻译走 stub（离线），签名层不出网。
process.env.TRANSLATE_STUB = "1";
process.env.FM_XMAS = "0";
delete process.env.FM_PREWARM;
delete process.env.ZHIPU_API_KEY;

const { HOT_TEAM_IDS, prewarmTeamSummaries } = await import("../lib/hotTeams.ts");
const { summaryId } = await import("../lib/translate.ts");

/* ------------------------------- fetch 编排 ------------------------------- */

const NAMES = {
  8456: "Manchester City",
  9825: "Arsenal",
  8633: "Real Madrid",
};

const TEXTS = {
  8456: [
    "Manchester City returned to winning ways with a 2-0 victory over Leeds.",
    "City have formally complained about the referee after the 2-2 draw.",
    "Transfer rumors suggest Erling Haaland could leave next summer.",
  ],
  9825: [
    "Arsenal's title defense hit another bump after a 1-1 draw.",
    "William Saliba made his long-awaited return from injury.",
    "Arsenal have intensified their search for a new striker.",
  ],
};

const net = { teamCalls: [], calls: [] };
/** 每个用例可替换的单队响应实现；返回 Response（或 reject）。 */
let teamImpl = (id) => jsonResponse(payloadFor(id));

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function payloadFor(id) {
  const name = NAMES[id] ?? `Team ${id}`;
  const texts = TEXTS[id] ?? [
    `Summary one for team ${id}.`,
    `Summary two for team ${id}.`,
    `Summary three for team ${id}.`,
  ];
  return {
    details: { id, name, primaryLeagueName: "Premier League" },
    overview: { newsSummary: { items: texts.map((summary) => ({ summary })) } },
  };
}

globalThis.fetch = async (url, init) => {
  const target = String(url);
  net.calls.push(target);
  const parsed = new URL(target);
  if (parsed.origin === "https://www.fotmob.com" && parsed.pathname === "/api/data/teams") {
    const id = Number(parsed.searchParams.get("id"));
    net.teamCalls.push({ id, url: target, headers: init?.headers ?? {}, init });
    return teamImpl(id);
  }
  throw new Error(`unexpected fetch: ${target}`);
};

/** 每个用例重置世界：内存库、请求记录、默认响应。 */
function resetWorld() {
  globalThis.__NEWS_ZH.clear();
  globalThis.__NEWS_ZH_WRITES.length = 0;
  globalThis.__FAIL_WRITES = false;
  net.teamCalls.length = 0;
  net.calls.length = 0;
  teamImpl = (id) => jsonResponse(payloadFor(id));
}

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

/* --------------------------------- 用例 --------------------------------- */

await check("① FM_PREWARM=0 → disabled 全零且不发请求", async () => {
  resetWorld();
  process.env.FM_PREWARM = "0";
  try {
    const stats = await prewarmTeamSummaries({ teamIds: [8456, 9825] });
    assert.equal(stats.disabled, true);
    assert.deepEqual(stats, {
      teams: 0,
      checked: 0,
      missing: 0,
      translated: 0,
      wrote: 0,
      failed: 0,
      elapsedMs: 0,
      disabled: true,
    });
    assert.equal(net.calls.length, 0, "关闭时不应发任何请求");
    assert.equal(globalThis.__NEWS_ZH.size, 0);
  } finally {
    delete process.env.FM_PREWARM;
  }
});

await check("② 正常预热两队 → 6 段全部翻译并写库", async () => {
  resetWorld();
  const stats = await prewarmTeamSummaries({ teamIds: [8456, 9825] });
  assert.equal(stats.teams, 2);
  assert.equal(stats.checked, 6);
  assert.equal(stats.missing, 6);
  assert.equal(stats.translated, 6);
  assert.equal(stats.wrote, 6);
  assert.equal(stats.failed, 0);
  assert.equal(stats.disabled, undefined);
  assert.equal(typeof stats.elapsedMs, "number");
  assert.ok(stats.elapsedMs >= 0);

  assert.equal(net.teamCalls.length, 2, "每队应各 fetch 一次");
  assert.deepEqual(
    net.teamCalls.map((call) => call.id).sort((a, b) => a - b),
    [8456, 9825],
  );
  const call = net.teamCalls.find((entry) => entry.id === 8456);
  assert.equal(call.headers.Referer, "https://www.fotmob.com/");
  assert.match(call.headers["User-Agent"], /Chrome/);
  assert.equal(call.headers["x-mas"], undefined, "FM_XMAS=0 时不应注入签名头");

  assert.equal(globalThis.__NEWS_ZH.size, 6);
  for (const row of globalThis.__NEWS_ZH.values()) {
    assert.equal(row.model, "stub");
    assert.match(row.title_zh, /^\[zh\] /);
  }
});

await check("③ 缓存全命中 → missing/translated/wrote 全 0、不再写库", async () => {
  // 沿用 ② 写入的缓存，只换一批请求记录。
  net.teamCalls.length = 0;
  net.calls.length = 0;
  const writesBefore = globalThis.__NEWS_ZH_WRITES.length;
  const stats = await prewarmTeamSummaries({ teamIds: [8456, 9825] });
  assert.equal(stats.teams, 2);
  assert.equal(stats.checked, 6);
  assert.equal(stats.missing, 0);
  assert.equal(stats.translated, 0);
  assert.equal(stats.wrote, 0);
  assert.equal(stats.failed, 0);
  assert.equal(net.teamCalls.length, 2, "每队仍需 fetch 一次才能知道摘要原文");
  assert.equal(globalThis.__NEWS_ZH_WRITES.length, writesBefore, "命中缓存不应再写库");
});

await check("④ 部分缓存命中 → 只补缺失的 1 段", async () => {
  net.teamCalls.length = 0;
  const writesBefore = globalThis.__NEWS_ZH_WRITES.length;
  const removed = TEXTS[8456][1];
  globalThis.__NEWS_ZH.delete(summaryId(removed));

  const stats = await prewarmTeamSummaries({ teamIds: [8456] });
  assert.equal(stats.teams, 1);
  assert.equal(stats.checked, 3);
  assert.equal(stats.missing, 1, "只有被删掉的那段算未命中");
  assert.equal(stats.translated, 1);
  assert.equal(stats.wrote, 1);
  assert.equal(stats.failed, 0);
  assert.equal(globalThis.__NEWS_ZH_WRITES.length, writesBefore + 1);
  assert.ok(globalThis.__NEWS_ZH.has(summaryId(removed)), "缺失段应被补翻并写回");
});

await check("⑤ 单队 fetch 抛错/非 2xx → failed+1、其余队照常、不抛错", async () => {
  resetWorld();
  teamImpl = (id) => {
    if (id === 8456) return Promise.reject(new Error("network down"));
    if (id === 8633) return jsonResponse({ error: "upstream" }, 502);
    return jsonResponse(payloadFor(id));
  };
  const stats = await prewarmTeamSummaries({ teamIds: [8456, 9825, 8633] });
  assert.equal(stats.teams, 3);
  assert.equal(stats.failed, 2, "抛错与非 2xx 都只记失败，不中断整体");
  assert.equal(stats.checked, 3, "只有成功那队计入摘要检查");
  assert.equal(stats.missing, 3);
  assert.equal(stats.translated, 3);
  assert.equal(stats.wrote, 3);
});

await check("⑥ 200 空 payload（未知 id）→ 不计失败、checked 为 0", async () => {
  resetWorld();
  teamImpl = () => jsonResponse({});
  const stats = await prewarmTeamSummaries({ teamIds: [8456] });
  assert.equal(stats.teams, 1);
  assert.equal(stats.checked, 0);
  assert.equal(stats.missing, 0);
  assert.equal(stats.translated, 0);
  assert.equal(stats.wrote, 0);
  assert.equal(stats.failed, 0);
});

await check("⑦ 摘要去重 + 空白过滤 + 每队最多 3 段", async () => {
  resetWorld();
  teamImpl = () =>
    jsonResponse({
      details: { id: 8456, name: "Manchester City" },
      overview: {
        newsSummary: {
          items: [
            { summary: "Duplicate paragraph." },
            { summary: "Duplicate paragraph." },
            { summary: "   " },
            { summary: "Second unique paragraph." },
            { summary: "Third unique paragraph." },
            { summary: "Fourth unique paragraph (should be dropped)." },
          ],
        },
      },
    });
  const stats = await prewarmTeamSummaries({ teamIds: [8456] });
  assert.equal(stats.teams, 1);
  assert.equal(stats.checked, 3, "去重 + 过滤空白后最多取 3 段");
  assert.equal(stats.missing, 3);
  assert.equal(stats.translated, 3);
  assert.equal(stats.wrote, 3);
  assert.equal(globalThis.__NEWS_ZH.size, 3);
});

await check("⑧ 写库失败 → translated 照计、wrote=0、不抛错", async () => {
  resetWorld();
  globalThis.__FAIL_WRITES = true;
  const stats = await prewarmTeamSummaries({ teamIds: [8456] });
  assert.equal(stats.teams, 1);
  assert.equal(stats.missing, 3);
  assert.equal(stats.translated, 3, "翻译本身成功");
  assert.equal(stats.wrote, 0, "写库失败 → 没有确认落库");
  assert.equal(stats.failed, 0, "写库失败不算球队处理失败");
  assert.equal(globalThis.__NEWS_ZH.size, 0);
});

await check("⑨ 预算耗尽 → 不再领新队，返回已处理统计", async () => {
  resetWorld();
  teamImpl = async (id) => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    return jsonResponse(payloadFor(id));
  };
  const startedAt = Date.now();
  const stats = await prewarmTeamSummaries({
    teamIds: [8456, 9825, 8633],
    budgetMs: 10,
    concurrency: 1,
  });
  assert.equal(stats.teams, 1, "第一队处理完已超预算，不应再领新队");
  assert.equal(stats.checked, 3);
  assert.equal(stats.failed, 0);
  assert.ok(Date.now() - startedAt >= 10);
  assert.ok(stats.elapsedMs >= 10);
  assert.equal(net.teamCalls.length, 1);
});

await check("⑩ HOT_TEAM_IDS 契约：热门球队齐全、id 唯一且为正整数", async () => {
  const required = [8456, 9825, 8633, 8636, 9823, 9885, 8586];
  for (const id of required) {
    assert.ok(HOT_TEAM_IDS.includes(id), `HOT_TEAM_IDS 缺少热门球队 ${id}`);
  }
  assert.ok(HOT_TEAM_IDS.length >= required.length);
  assert.equal(new Set(HOT_TEAM_IDS).size, HOT_TEAM_IDS.length, "id 不应重复");
  for (const id of HOT_TEAM_IDS) {
    assert.ok(Number.isInteger(id) && id > 0, `非法 id: ${id}`);
  }
});

/* -------------------------------- 汇总输出 -------------------------------- */

if (failures.length > 0) {
  console.log(`\n${pass} passed, ${failures.length} failed`);
  for (const failure of failures) {
    console.log(`\n[${failure.name}]`);
    console.log(failure.err instanceof Error ? failure.err.stack : String(failure.err));
  }
  process.exitCode = 1;
} else {
  console.log(`\n${pass} passed, 0 failed`);
}
