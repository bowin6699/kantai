#!/usr/bin/env node
/**
 * Round 41-E：中文译文「拉丁专名被清洗误删」单测。
 *
 * 背景（线上真实缺陷）：自然中文不带空格，`postCleanZh` 的 stripGluedLatin() 与
 * `cleanBodyResidue` 的 stripResidualLatin() 会删「紧贴汉字的拉丁串」，
 * 「曼城已正式向Pro Ref投诉」被逐 token 删成「曼城已正式向 投诉」、
 * 「机构PGMOL对此」被删成「机构对此」。
 *
 * 覆盖：
 *   ① 专名白名单 + protect/restore 基本契约（无命中原样返回、往返还原、
 *      多空格归一、大小写精确、重复调用幂等）；
 *   ② postCleanZh：原来的 5 个误删反例全部保留 Pro Ref / PGMOL；
 *   ③ postCleanZh：普通噪声照旧清理（XYZ、de Bruyne 残渣）、VAR/xG 白名单不变、
 *      英文整句不受影响、连续调用幂等；
 *   ④ cleanBodyResidue（标题/摘要 cleanZh 与文章正文共用）：反例保留 + 正例清理
 *      （德布劳yne→德布劳内、博德/Glimt→博德闪耀）+ 幂等；
 *   ⑤ cleanZh（标题/摘要链路）同样保留专名；
 *   ⑥ 占位符边界：原文含 \uE000/\uE001 时不崩溃、原样保留、不乱序。
 *
 * 为了让 translate.ts 在纯 Node 下加载（与 test-summary-batch.mjs 同法）：
 *   - `server-only` / `next/server` 打桩；
 *   - `./db` 换成内存版（本测试不读写缓存，只要能 import）；
 *   - 相对导入省略 `.ts` 后缀时补全；`.json` 用 load hook 交付。
 *
 * 运行：node --experimental-strip-types scripts/test-proper-nouns.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

/** Node ESM 不补全扩展名，而源码用的是 TS 风格 `./zhNames`；这里兜底成 `.ts`。 */
function withTsExtension(specifier) {
  if (!specifier.startsWith(".")) return null;
  if (/\.[cm]?[jt]sx?$/.test(specifier)) return null;
  return `${specifier}.ts`;
}

const DB_STUB = `
const g = globalThis;
g.__PN_NEWS_ZH = new Map();
export function getNewsZh(ids) {
  const out = new Map();
  for (const id of ids) {
    const row = g.__PN_NEWS_ZH.get(id);
    if (row) out.set(id, row);
  }
  return out;
}
export function transaction(fn) { return fn(); }
export function upsertNewsZh(row) { g.__PN_NEWS_ZH.set(row.id, { ...row }); }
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
        source: "export function after(task) { globalThis.__PN_AFTER?.push?.(task); }",
        shortCircuit: true,
      };
    }
    if (url === "stub:db") {
      return { format: "module", source: DB_STUB, shortCircuit: true };
    }
    // 源码里 `import generated from "./zhNames.generated.json"` 没有 import attribute。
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

const {
  PROPER_NOUN_ALLOWLIST,
  protectProperNouns,
  restoreProperNouns,
  postCleanZh,
} = await import("../lib/translateGuard.ts");
const { cleanBodyResidue, cleanZh } = await import("../lib/translate.ts");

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

const hasLatin = (text) => /[A-Za-z]/.test(text);

/* --------------------------------- 用例 --------------------------------- */

await check("① 专名白名单包含 Pro Ref / PGMOL（多词 + 单词）", () => {
  assert.ok(PROPER_NOUN_ALLOWLIST.includes("Pro Ref"), "多词专名 Pro Ref 必须在白名单");
  assert.ok(PROPER_NOUN_ALLOWLIST.includes("PGMOL"), "单词专名 PGMOL 必须在白名单");
});

await check("② protect/restore 基本契约：无命中原样返回 + 往返还原", () => {
  const plain = "曼城2-0战胜利兹联，哈兰德进球。";
  assert.equal(protectProperNouns(plain), plain, "无命中时 protect 不得改动");
  assert.equal(restoreProperNouns(plain), plain, "无占位符时 restore 不得改动");
  assert.equal(protectProperNouns(""), "", "空串安全");
  assert.equal(restoreProperNouns(""), "", "空串安全");

  const zh = "曼城已正式向Pro Ref投诉他们认为裁判表现不佳。";
  const guarded = protectProperNouns(zh);
  assert.notEqual(guarded, zh, "命中专名后应替换成占位符");
  assert.ok(!hasLatin(guarded), `占位符中不应再有拉丁字母：${guarded}`);
  assert.equal(restoreProperNouns(guarded), zh, "protect → restore 必须完整还原原文");
});

await check("③ 多词专名允许词间多空格；大小写精确匹配", () => {
  const spaced = "曼城已正式向Pro   Ref投诉。";
  const guarded = protectProperNouns(spaced);
  assert.ok(!hasLatin(guarded), "多空格写法也应被保护");
  const restored = restoreProperNouns(guarded);
  assert.ok(restored.includes("Pro Ref"), `还原应得到规范化专名：${restored}`);

  // 大小写精确：普通小写 pro / ref 不能被保护（否则会放行普通英文噪声）。
  const lower = "他们讨论pro ref的判罚。";
  assert.equal(protectProperNouns(lower), lower, "小写普通词不得被保护");

  // 词边界：PGMOLX 这类更长的拉丁串不是白名单专名。
  assert.equal(protectProperNouns("机构PGMOLX回应"), "机构PGMOLX回应", "更长的拉丁串不得命中");
  assert.notEqual(protectProperNouns("机构PGMOL回应"), "机构PGMOL回应", "独立 PGMOL 必须命中");
});

await check("④ protect/restore 重复调用幂等（不会二次占位/二次还原）", () => {
  const zh = "他批评了PGMOL和Pro Ref的判罚。";
  const once = protectProperNouns(zh);
  assert.equal(protectProperNouns(once), once, "protect 幂等");
  const restored = restoreProperNouns(once);
  assert.equal(restored, zh, "restore 还原");
  assert.equal(restoreProperNouns(restored), restored, "restore 幂等");
});

await check("⑤ postCleanZh 反例：向Pro Ref投诉不再缺词", () => {
  const cases = [
    "曼城已正式向Pro Ref投诉他们认为裁判表现不佳。",
    "曼城已正式向Pro Ref 投诉。",
    "曼城已正式向 Pro Ref投诉。",
    "英超裁判机构PGMOL对此作出回应。",
    "他批评了PGMOL和Pro Ref的判罚。",
    "PGMOL与Pro Ref均未置评。",
  ];
  for (const input of cases) {
    const out = postCleanZh(input);
    assert.ok(out.includes("Pro Ref") || out.includes("PGMOL"), `专名被删：${input} → ${out}`);
    assert.ok(!out.includes("向 投诉"), `出现缺词「向 投诉」：${input} → ${out}`);
  }
  // 逐条精确保留：这几段除了专名本不该有任何变化。
  for (const input of cases) {
    assert.equal(postCleanZh(input), input, `postCleanZh 不应改动专名段落：${input}`);
  }
});

await check("⑥ postCleanZh 正例：普通拉丁噪声照旧清理", () => {
  assert.equal(postCleanZh("机构XYZ对此回应"), "机构对此回应", "XYZ 不在白名单，仍应删除");
  assert.equal(postCleanZh("德布劳yne回归"), "德布劳回归", "半译名尾巴仍被清掉");
  assert.equal(
    postCleanZh("曼城xG领先，VAR未介入。"),
    "曼城xG领先，VAR未介入。",
    "既有 xG / VAR 白名单行为不变",
  );
  const english = "Manchester City beat Leeds 2-0.";
  assert.equal(postCleanZh(english), english, "英文整句不受影响");
});

await check("⑦ postCleanZh 连续调用幂等", () => {
  const input = "曼城已正式向Pro Ref投诉，机构XYZ裁决，德布劳yne复出，PGMOL回应。";
  const once = postCleanZh(input);
  assert.ok(once.includes("Pro Ref") && once.includes("PGMOL"), `首轮丢失专名：${once}`);
  assert.ok(!once.includes("XYZ"), `首轮未清理噪声：${once}`);
  assert.equal(postCleanZh(once), once, "postCleanZh 必须幂等");
});

await check("⑧ cleanBodyResidue 反例保留 + 正例清理（正文/标题共用链路）", () => {
  for (const input of [
    "曼城已正式向Pro Ref投诉他们认为裁判表现不佳。",
    "曼城已正式向Pro Ref 投诉。",
    "曼城已正式向 Pro Ref投诉。",
    "英超裁判机构PGMOL对此作出回应。",
    "他批评了PGMOL和Pro Ref的判罚。",
  ]) {
    assert.equal(cleanBodyResidue(input), input, `cleanBodyResidue 丢失专名：${input}`);
  }

  assert.equal(cleanBodyResidue("德布劳yne回归"), "德布劳内回归", "德布劳yne→德布劳内");
  assert.equal(cleanBodyResidue("博德/Glimt"), "博德闪耀", "博德/Glimt→博德闪耀");
  assert.equal(cleanBodyResidue("机构XYZ对此回应"), "机构对此回应", "XYZ 仍应删除");
  assert.equal(
    cleanBodyResidue("曼城xG为2.1，VAR介入。"),
    "曼城xG为2.1，VAR介入。",
    "KEEP_LATIN 既有行为不变",
  );
  const english = "Manchester City beat Leeds 2-0.";
  assert.equal(cleanBodyResidue(english), english, "英文整句不受影响");

  const input = "曼城已正式向Pro Ref投诉，机构XYZ裁决。";
  const once = cleanBodyResidue(input);
  assert.equal(cleanBodyResidue(once), once, "cleanBodyResidue 必须幂等");
});

await check("⑨ cleanZh（标题/摘要缓存链路）保留专名", () => {
  const cases = [
    "曼城已正式向Pro Ref投诉他们认为裁判表现不佳。",
    "英超裁判机构PGMOL对此作出回应。",
    "他批评了PGMOL和Pro Ref的判罚。",
  ];
  for (const input of cases) {
    assert.equal(cleanZh(input), input, `cleanZh 丢失专名：${input} → ${cleanZh(input)}`);
  }
  assert.equal(cleanZh("机构XYZ对此回应。"), "机构对此回应。", "cleanZh 仍清理非白名单噪声");
  assert.equal(cleanZh("德布劳yne回归。"), "德布劳内回归。", "cleanZh 半译名修复不变");
});

await check("⑩ 占位符边界：原文含 \\uE000 / \\uE001 不崩溃、不乱序", () => {
  const START = "\uE000";
  const END = "\uE001";

  // protect 遇到私有区字符时跳过保护（原样返回），绝不崩。
  const dirty = `曼城${START}向Pro Ref投诉${END}。`;
  assert.equal(protectProperNouns(dirty), dirty, "含定界符时 protect 应原样返回");

  // restore 只认「\uE000 + 数字 + \uE001」，孤立字符原样保留、顺序不变。
  const loners = `甲${START}乙${END}丙`;
  assert.equal(restoreProperNouns(loners), loners, "孤立定界符不得被 restore 改动");

  // 走完整清洗链路：不抛异常、两个定界符都还在、顺序不乱。
  const cleaned = postCleanZh(dirty);
  assert.ok(cleaned.includes(START), `清洗后应保留 ${START}`);
  assert.ok(cleaned.includes(END), `清洗后应保留 ${END}`);
  assert.ok(cleaned.indexOf(START) < cleaned.indexOf(END), "定界符顺序不得颠倒");

  // 私有区 + 数字 + 定界符（形似合法占位符）：不得被 restore 误还原成白名单词条。
  for (const [input, forbidden] of [
    [`甲${START}0${END}乙`, "PGMOL"],
    [`甲${START}1${END}乙`, "Pro Ref"],
    [`甲${START}01${END}乙`, "Pro Ref"],
  ]) {
    assert.equal(postCleanZh(input), input, `形似占位符不得被误还原：${input}`);
    assert.ok(!postCleanZh(input).includes(forbidden), `不得注入白名单词条：${forbidden}`);
    assert.equal(cleanBodyResidue(input), input, `cleanBodyResidue 同样不得误还原：${input}`);
  }

  // PUA 与真实专名混排：本轮跳过保护（fail-safe），仍按旧清洗删掉 Pro Ref，
  // 但绝不能把 PUA 数字串还原成 PGMOL / Pro Ref。
  const mixed = `甲${START}0${END}向Pro Ref投诉`;
  const mixedCleaned = postCleanZh(mixed);
  assert.ok(!mixedCleaned.includes("PGMOL"), "混排时不得注入 PGMOL");
  assert.equal(postCleanZh(mixed), mixedCleaned, "混排清洗必须幂等");
});

/* -------------------------------- 结果汇总 -------------------------------- */

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  for (const { name, err } of failures) console.error(`\n✗ ${name}\n${err?.stack ?? err}`);
  process.exit(1);
}
