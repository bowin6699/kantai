#!/usr/bin/env node
/**
 * Round 41-D：`lib/footballGlossary.ts` 词表扩充单测。
 *
 * 覆盖：
 *   ① 大俱乐部标准译名齐全（新增条目 + 既有的 Real Madrid / Borussia Dortmund /
 *      Sporting CP 一起回归，防止以后误删）；
 *   ② 常用球员全名命中，且无变音符写法（Gyokeres / Mbappe / Odegaard / Martinez）
 *      也能命中正确译名；
 *   ③ 绰号 aliases：Viktor Gyokeres → 哲凯赖什、Spurs → 托特纳姆热刺、
 *      Gunners → 阿森纳、PSG → 巴黎圣日耳曼；
 *   ④ glossaryPromptBlock 输出严格是 `- EN → ZH` 一行一条；
 *   ⑤ matchGlossaryForText 最多 24 条的上限没有因词表变大而失效。
 *
 * 说明：只对「必须命中」写断言，不对大小写/普通英文词的误命中行为写死断言
 * （匹配是大小写不敏感的正则，误命中属于词表取舍而非契约）。
 *
 * 运行：node --experimental-strip-types scripts/test-glossary.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// 源码使用 TS 风格的无扩展名相对导入（如 lib/zhNames.ts → ./zhCountries）；
// Node ESM 不做扩展名补全，这里补一个解析兜底（与 test-fm-cached.mjs 同法）。
function withTsExtension(specifier) {
  if (!specifier.startsWith(".")) return null;
  if (/\.[cm]?[jt]sx?$/.test(specifier)) return null;
  return `${specifier}.ts`;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const withTs = withTsExtension(specifier);
      if (!withTs) throw error;
      return nextResolve(withTs, context);
    }
  },
  load(url, context, nextLoad) {
    // lib/zhNames.ts 用 `import data from "./zhNames.generated.json"`（Next 允许无属性）。
    if (url.endsWith(".json") && url.startsWith("file:")) {
      const source = readFileSync(new URL(url), "utf8");
      return { format: "module", source: `export default ${source};`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

import {
  FOOTBALL_GLOSSARY,
  filterOverlappingEntries,
  glossaryPromptBlock,
  matchGlossaryForText,
} from "../lib/footballGlossary.ts";

/* ------------------------------- 断言框架 ------------------------------- */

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

/** 文本命中的词条里是否包含指定中文译名。 */
function hitsZh(text, zh) {
  return matchGlossaryForText(text).some((entry) => entry.zh === zh);
}

/* --------------------------------- 用例 --------------------------------- */

/** 大俱乐部：第一列是喂给 matchGlossaryForText 的英文写法，第二列是标准中文译名。 */
const CLUBS = [
  ["Arsenal", "阿森纳"],
  ["Manchester City", "曼城"],
  ["Manchester United", "曼联"],
  ["Liverpool", "利物浦"],
  ["Tottenham Hotspur", "托特纳姆热刺"],
  ["Chelsea", "切尔西"],
  ["Everton", "埃弗顿"],
  ["Bournemouth", "伯恩茅斯"],
  ["Leeds United", "利兹联"],
  ["Aston Villa", "阿斯顿维拉"],
  ["Newcastle United", "纽卡斯尔联"],
  ["West Ham", "西汉姆联"],
  ["Crystal Palace", "水晶宫"],
  ["Brighton", "布莱顿"],
  ["Wolves", "狼队"],
  ["Fulham", "富勒姆"],
  ["Brentford", "布伦特福德"],
  ["Nottingham Forest", "诺丁汉森林"],
  ["Real Madrid", "皇家马德里"],
  ["Barcelona", "巴塞罗那"],
  ["Atletico Madrid", "马德里竞技"],
  ["Bayern Munich", "拜仁慕尼黑"],
  ["Borussia Dortmund", "多特蒙德"],
  ["Juventus", "尤文图斯"],
  ["Inter Milan", "国际米兰"],
  ["AC Milan", "AC米兰"],
  ["Napoli", "那不勒斯"],
  ["Paris Saint-Germain", "巴黎圣日耳曼"],
  ["Ajax", "阿贾克斯"],
  ["Benfica", "本菲卡"],
  ["Porto", "波尔图"],
  ["Sporting CP", "葡萄牙体育"],
  ["Celtic", "凯尔特人"],
  ["Rangers", "格拉斯哥流浪者"],
  ["Flamengo", "弗拉门戈"],
  ["Boca Juniors", "博卡青年"],
  ["River Plate", "河床"],
];

/** 常用球员：英文输入（含无变音符写法）→ 标准中文译名。 */
const PLAYERS = [
  ["Erling Haaland", "哈兰德"],
  ["Viktor Gyokeres", "哲凯赖什"],
  ["Noni Madueke", "马杜埃克"],
  ["Jude Bellingham", "贝林厄姆"],
  ["Jobe Bellingham", "乔布·贝林厄姆"],
  ["Rayan Cherki", "谢尔基"],
  ["Phil Foden", "福登"],
  ["Bukayo Saka", "萨卡"],
  ["Martin Odegaard", "厄德高"],
  ["Mohamed Salah", "萨拉赫"],
  ["Virgil van Dijk", "范戴克"],
  ["Harry Kane", "凯恩"],
  ["Kylian Mbappe", "姆巴佩"],
  ["Vinicius Junior", "维尼修斯"],
  ["Rodri", "罗德里"],
  ["Cole Palmer", "帕尔默"],
  ["Alexander Isak", "伊萨克"],
  ["Bruno Fernandes", "布鲁诺·费尔南德斯"],
  ["Declan Rice", "赖斯"],
  ["Lautaro Martinez", "劳塔罗"],
  ["Marcus Rashford", "拉什福德"],
];

await check("① 大俱乐部标准译名齐全", () => {
  for (const [en, zh] of CLUBS) {
    assert.ok(hitsZh(en, zh), `「${en}」应命中译名「${zh}」`);
  }
});

await check("② 常用球员全名 + 无变音符写法命中", () => {
  for (const [en, zh] of PLAYERS) {
    assert.ok(hitsZh(en, zh), `「${en}」应命中译名「${zh}」`);
  }
});

await check("③ aliases / 绰号命中", () => {
  assert.ok(
    matchGlossaryForText("Viktor Gyokeres scored").some((entry) => entry.zh === "哲凯赖什"),
    "Viktor Gyokeres 应命中哲凯赖什",
  );
  assert.ok(hitsZh("Spurs", "托特纳姆热刺"), "Spurs → 托特纳姆热刺");
  assert.ok(hitsZh("Gunners", "阿森纳"), "Gunners → 阿森纳");
  assert.ok(hitsZh("PSG", "巴黎圣日耳曼"), "PSG → 巴黎圣日耳曼");
  assert.ok(hitsZh("Bayern", "拜仁慕尼黑"), "Bayern → 拜仁慕尼黑");
  assert.ok(hitsZh("Wolverhampton Wanderers", "狼队"));
});

await check("④ glossaryPromptBlock 每行都是 `- EN → ZH`", () => {
  assert.equal(glossaryPromptBlock([]), "", "空词条应返回空串");
  const entries = matchGlossaryForText("Arsenal beat Chelsea 2-0");
  const block = glossaryPromptBlock(entries);
  const lines = block.split("\n");
  assert.equal(lines.length, entries.length);
  for (const line of lines) {
    assert.match(line, /^- .+ → .+$/, `格式不符：${line}`);
  }
  assert.ok(lines.includes("- Arsenal → 阿森纳"), block);
  assert.ok(lines.includes("- Chelsea → 切尔西"), block);
});

await check("⑤ 词表扩大后命中上限仍为 24 条", () => {
  const crowded =
    "Arsenal, Manchester City, Manchester United, Liverpool, Tottenham Hotspur, Chelsea, " +
    "Everton, Bournemouth, Leeds United, Aston Villa, Newcastle United, West Ham, " +
    "Crystal Palace, Brighton, Wolves, Fulham, Brentford, Nottingham Forest, Barcelona, " +
    "Real Madrid, Bayern Munich, Borussia Dortmund, Juventus, Inter Milan, AC Milan, " +
    "Napoli, Paris Saint-Germain, Ajax, Benfica, Porto, Celtic, Rangers, Flamengo, " +
    "Boca Juniors and River Plate all played.";
  const hits = matchGlossaryForText(crowded);
  assert.equal(hits.length, 24, `命中 ${hits.length} 条，应被截断为 24 条`);
});

await check("⑥ 词表无重复 en（防止新增条目与旧条目撞名）", () => {
  const seen = new Set();
  for (const entry of FOOTBALL_GLOSSARY) {
    assert.ok(!seen.has(entry.en), `重复词条：${entry.en}`);
    seen.add(entry.en);
  }
  assert.ok(FOOTBALL_GLOSSARY.length >= 100, `词表只有 ${FOOTBALL_GLOSSARY.length} 条，扩充不完整`);
});

await check("⑦ 俱乐部词条与全站 zhTeam 译名不冲突（Review B3 回归）", async () => {
  const { zhTeam } = await import("../lib/zhNames.ts");
  // 只校验「zhTeam 能给出中文标准名」的条目；绰号/专有名词（The Blues/Spurs）跳过。
  const conflicts = [];
  for (const entry of FOOTBALL_GLOSSARY) {
    const global = zhTeam(entry.en);
    if (!global || global === entry.en || !/[\u4e00-\u9fff]/.test(global)) continue;
    if (entry.zh.includes(global) || global.includes(entry.zh)) continue;
    conflicts.push(`${entry.en}: glossary「${entry.zh}」 vs zhTeam「${global}」`);
  }
  assert.deepEqual(conflicts, [], `词表与全站译名冲突：\n${conflicts.join("\n")}`);
});

await check("⑧ 全名/短名重叠条目不重复注入（Review P1-5 回归）", () => {
  const deduped = filterOverlappingEntries(matchGlossaryForText("Jobe Bellingham scored, Bruno Fernandes assisted"));
  const ens = deduped.map((e) => e.en);
  assert.ok(ens.includes("Jobe Bellingham") || ens.includes("Bruno Fernandes") || ens.includes("Bellingham") || ens.includes("Fernandes"), ens.join(","));
  // 同一实体只保留最长词条：命中 Jobe Bellingham 时不应再出现裸 Bellingham
  if (ens.includes("Jobe Bellingham")) assert.ok(!ens.includes("Bellingham"), ens.join(","));
  if (ens.includes("Bruno Fernandes")) assert.ok(!ens.includes("Fernandes"), ens.join(","));
});

/* -------------------------------- 结果汇总 -------------------------------- */

console.log(`\n词表条目：${FOOTBALL_GLOSSARY.length} 条（含 round-41-D 新增）`);
console.log(`${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  for (const { name, err } of failures) console.error(`\n✗ ${name}\n${err?.stack ?? err}`);
  process.exit(1);
}
