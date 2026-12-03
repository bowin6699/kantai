#!/usr/bin/env node
/**
 * `lib/translate.ts` Round 41-A「每日摘要整批上下文翻译」单测。
 *
 * 覆盖：
 *   ① 智谱成功：3 段一次请求、严格 JSON 解析、写缓存（模型 = zhipu:…#b1）；
 *   ② 请求体确实携带「球队上下文 + 命中术语表」，user 是一整个 JSON paragraphs 数组；
 *   ③ 整批 JSON 解析失败 → **整批**降级 B 站，B 站 system 里注入同一份术语表；
 *   ④ 智谱质检不过（实体张冠李戴）→ 带 issues 修订一次，第二次合格才写缓存；
 *   ⑤ B 站兜底仍实体错译 → 不写缓存、返回空 Map（宁保留英文）；
 *   ⑥ 版本 bump：旧版本（#a2）摘要缓存不再命中，触发重译并覆盖为新版本；
 *   ⑦ 缓存完全命中时 0 次上游请求。
 *
 * 为了让 translate.ts 在纯 Node 下加载：
 *   - `server-only` 与 `next/server` 打桩；
 *   - `./db` 换成内存版 news_zh 表（记录每次写入）；
 *   - 相对导入省略 `.ts` 后缀时补全；
 *   - `globalThis.fetch` 按 URL 分派：智谱 / B 站两路可编排。
 *
 * 运行：node --experimental-strip-types scripts/test-summary-batch.mjs
 */

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Node ESM 不补全扩展名，而源码用的是 TS 风格 `./fotmob`；这里兜底成 `.ts`。 */
function withTsExtension(specifier) {
  if (!specifier.startsWith(".")) return null;
  if (/\.[cm]?[jt]sx?$/.test(specifier)) return null;
  return `${specifier}.ts`;
}

const DB_STUB = `
const g = globalThis;
g.__NEWS_ZH = new Map();
g.__NEWS_ZH_WRITES = [];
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
  g.__NEWS_ZH.set(row.id, { ...row });
  g.__NEWS_ZH_WRITES.push({ ...row });
}
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "stub:server-only", shortCircuit: true };
    if (specifier === "next/server") return { url: "stub:next-server", shortCircuit: true };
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
    if (url === "stub:next-server") {
      return {
        format: "module",
        source: "export function after(task) { globalThis.__AFTER_QUEUE.push(task); }",
        shortCircuit: true,
      };
    }
    if (url === "stub:db") {
      return { format: "module", source: DB_STUB, shortCircuit: true };
    }
    // 源码里 `import zh from "./zhNames.generated.json"` 没有 import attribute，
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

globalThis.__AFTER_QUEUE = [];

process.env.ZHIPU_API_KEY = "test-key-not-real";
process.env.ZHIPU_MODEL = "glm-4-flash-250414";
process.env.TRANSLATE_TIMEOUT_MS = "8000";

const { translateSummaries, readSummaryCache, summaryId } = await import("../lib/translate.ts");

const ZHIPU_URL = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
const INDEX_URL = "https://index-translate.bilibili.com/v1/chat/completions";
const ZHIPU_MODEL_TAG = "zhipu:glm-4-flash-250414#b1";
const INDEX_MODEL_TAG = "Index-Translate-2B#p6";

const CONTEXT = {
  teamEn: "Manchester City",
  teamZh: "曼城",
  leagueEn: "Premier League",
  leagueZh: "英超",
  opponentEn: "Brentford",
  opponentZh: "布伦特福德",
};

const EN = [
  "Manchester City beat Leeds 2-0, Erling Haaland scored his 100th goal.",
  "City complained about the referee after drawing 2-2 with Arsenal, Viktor Gyokeres handled the ball.",
  "Transfer talk: Haaland, Rayan Cherki and Phil Foden linked with Brentford.",
];
const ZH_GOOD = [
  "曼城2-0战胜利兹联，哈兰德打入个人第100球。",
  "曼城2-2战平阿森纳后投诉裁判，哲凯赖什手球。",
  "转会传闻：哈兰德、谢尔基与福登被传将加盟布伦特福德。",
];
const ZH_BAD_ENTITY = [
  "托特纳姆热刺2-0战胜利兹联，凯恩打入个人第100球。",
  "托特纳姆热刺2-2战平阿森纳后投诉裁判。",
  "转会传闻：凯恩被传将加盟布伦特福德。",
];

const ids = EN.map((text) => summaryId(text));

/* ------------------------------- fetch 编排 ------------------------------- */

const net = { calls: [], zhipu: [], index: [] };

function jsonResponse(content) {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

globalThis.fetch = async (url, init) => {
  const target = String(url);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  net.calls.push(target);
  if (target === ZHIPU_URL) {
    net.zhipu.push(body);
    return net.zhipuImpl(body);
  }
  if (target === INDEX_URL) {
    net.index.push(body);
    return net.indexImpl(body);
  }
  throw new Error(`unexpected fetch: ${target}`);
};

/** 每个用例重置世界。 */
function resetWorld() {
  globalThis.__NEWS_ZH.clear();
  globalThis.__NEWS_ZH_WRITES.length = 0;
  net.calls.length = 0;
  net.zhipu.length = 0;
  net.index.length = 0;
  net.zhipuImpl = () => jsonResponse(JSON.stringify({ paragraphs: ZH_GOOD }));
  net.indexImpl = (body) => {
    const text = String(body?.messages?.[1]?.content ?? "");
    const i = EN.indexOf(text);
    return jsonResponse(i >= 0 ? ZH_GOOD[i] : "无关段落译文。");
  };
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

/* --------------------------------- 用例 --------------------------------- */

await check("① 智谱成功：3 段一次请求 + 严格 JSON 写缓存", async () => {
  resetWorld();
  const zh = await translateSummaries(
    EN.map((text, i) => ({ id: ids[i], text })),
    CONTEXT,
  );
  assert.equal(zh.size, 3);
  assert.deepEqual([...zh.values()], ZH_GOOD);
  assert.equal(net.zhipu.length, 1, "整篇只应发一次智谱请求");
  assert.equal(net.index.length, 0);
  assert.equal(globalThis.__NEWS_ZH_WRITES.length, 3);
  for (const row of globalThis.__NEWS_ZH_WRITES) assert.equal(row.model, ZHIPU_MODEL_TAG);
});

await check("② 请求携带球队上下文 + 术语表，user 为整段 JSON", async () => {
  const body = net.zhipu[0];
  const system = String(body.messages[0].content);
  assert.ok(system.includes("曼城"), "system 应带球队中文名上下文");
  assert.ok(system.includes("布伦特福德"), "system 应带对手中文名上下文");
  assert.ok(system.includes("哈兰德"), "system 应注入命中术语（Haaland）");
  const user = JSON.parse(String(body.messages[1].content));
  assert.equal(user.paragraphs.length, 3, "user 应一次带上全部 3 段");
  assert.equal(user.paragraphs[0], EN[0]);
});

await check("③ 整批 JSON 解析失败 → 整批降级 B 站且注入术语表", async () => {
  resetWorld();
  net.zhipuImpl = () => jsonResponse("抱歉，这不是 JSON");
  const zh = await translateSummaries(
    EN.map((text, i) => ({ id: ids[i], text })),
    CONTEXT,
  );
  assert.equal(net.zhipu.length, 1);
  assert.equal(net.index.length, 3, "B 站应逐段补齐整批");
  assert.deepEqual([...zh.values()], ZH_GOOD);
  for (const body of net.index) {
    const system = String(body.messages[0].content);
    assert.ok(system.includes("哈兰德"), "B 站 system 必须注入同一份术语表");
    assert.ok(system.includes("曼城"));
  }
  for (const row of globalThis.__NEWS_ZH_WRITES) assert.equal(row.model, INDEX_MODEL_TAG);
});

await check("④ 智谱实体错译 → 带 issues 修订一次，合格后才写缓存", async () => {
  resetWorld();
  let attempt = 0;
  net.zhipuImpl = () => {
    attempt += 1;
    return attempt === 1
      ? jsonResponse(JSON.stringify({ paragraphs: ZH_BAD_ENTITY }))
      : jsonResponse(JSON.stringify({ paragraphs: ZH_GOOD }));
  };
  const zh = await translateSummaries(
    EN.map((text, i) => ({ id: ids[i], text })),
    CONTEXT,
  );
  assert.equal(net.zhipu.length, 2, "第一次不合格后应带问题清单重试一次");
  const retrySystem = String(net.zhipu[1].messages[0].content);
  assert.ok(retrySystem.includes("上一版译文的问题"), "修订请求应回灌质检问题");
  assert.equal(zh.size, 3);
  assert.deepEqual([...zh.values()], ZH_GOOD);
  for (const row of globalThis.__NEWS_ZH_WRITES) assert.equal(row.model, ZHIPU_MODEL_TAG);
});

await check("⑤ B 站兜底仍实体错译 → 不写缓存、保留英文", async () => {
  resetWorld();
  net.zhipuImpl = () => jsonResponse("not json");
  net.indexImpl = (body) => {
    const text = String(body?.messages?.[1]?.content ?? "");
    const i = EN.indexOf(text);
    return jsonResponse(i >= 0 ? ZH_BAD_ENTITY[i] : "无关段落译文。");
  };
  const zh = await translateSummaries(
    EN.map((text, i) => ({ id: ids[i], text })),
    CONTEXT,
  );
  assert.equal(zh.size, 0);
  assert.equal(globalThis.__NEWS_ZH_WRITES.length, 0, "质检不过绝不能写坏缓存");
});

await check("⑥ 版本 bump：旧 #a2 摘要不再命中，触发重译并覆盖", async () => {
  resetWorld();
  for (let i = 0; i < EN.length; i += 1) {
    globalThis.__NEWS_ZH.set(ids[i], {
      id: ids[i],
      title_en: EN[i],
      title_zh: "旧版本译文",
      model: "zhipu:glm-4-flash-250414#a2",
      updated_at: 1,
    });
  }
  assert.equal(readSummaryCache(ids).size, 0, "旧版本缓存不得复用");
  const zh = await translateSummaries(
    EN.map((text, i) => ({ id: ids[i], text })),
    CONTEXT,
  );
  assert.equal(net.zhipu.length, 1, "旧缓存应触发重译");
  assert.equal(zh.size, 3);
  assert.equal(globalThis.__NEWS_ZH.get(ids[0]).model, ZHIPU_MODEL_TAG);
});

await check("⑧ B 站兜底写入的当前版本行，在智谱可用时也能读回（不重复请求）", async () => {
  resetWorld();
  net.zhipuImpl = () => jsonResponse("not json, force index fallback");
  await translateSummaries(
    EN.map((text, i) => ({ id: ids[i], text })),
    CONTEXT,
  );
  const firstZhipuCalls = net.zhipu.length;
  const firstIndexCalls = net.index.length;
  assert.ok(firstIndexCalls >= 3, "应先整批降级到 B 站");
  assert.equal(readSummaryCache(ids).size, 3, "B 站兜底行必须能被页面读回");
  const zh = await translateSummaries(
    EN.map((text, i) => ({ id: ids[i], text })),
    CONTEXT,
  );
  assert.equal(zh.size, 3);
  assert.equal(net.zhipu.length, firstZhipuCalls, "命中缓存后不得再请求智谱");
  assert.equal(net.index.length, firstIndexCalls, "命中缓存后不得再请求 B 站");
  for (const row of globalThis.__NEWS_ZH_WRITES) assert.equal(row.model, INDEX_MODEL_TAG);
});

await check("⑦ 当前版本全命中：0 次上游请求", async () => {
  net.calls.length = 0;
  net.zhipu.length = 0;
  net.index.length = 0;
  const zh = await translateSummaries(
    EN.map((text, i) => ({ id: ids[i], text })),
    CONTEXT,
  );
  assert.equal(net.calls.length, 0, net.calls.join(","));
  assert.equal(zh.size, 3);
  assert.equal(readSummaryCache(ids).size, 3);
});

/* -------------------------------- 结果汇总 -------------------------------- */

await tick();
console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  for (const { name, err } of failures) console.error(`\n✗ ${name}\n${err?.stack ?? err}`);
  process.exit(1);
}
