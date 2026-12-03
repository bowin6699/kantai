/**
 * 球员中文名覆盖率统计。
 *
 * 用法：node scripts/zh-coverage.mjs
 *
 * 从 .data/onefootball.db 的 players 表读取全部球员名，调用 lib/zhPlayers.ts 的
 * zhPlayer（词典优先、音译兜底），输出：
 *   - 总人数、词典命中、音译兜底、仍为空/仍为拉丁
 *   - 固定种子随机抽 40 个名字，打印「英文 → 中文」供人工检查
 *
 * 注意：Node 不能直接 import .ts，这里用项目自带的 typescript 做内存转译，
 * 不写临时文件、不改构建产物。node:sqlite 需要 Node 22+。
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DB_PATH = join(ROOT, ".data", "onefootball.db");

const cache = new Map();

function loadTs(file) {
  const cached = cache.get(file);
  if (cached) return cached;

  const source = readFileSync(file, "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: file,
  }).outputText;

  const mod = { exports: {} };
  const localRequire = (spec) => {
    if (spec.startsWith(".")) {
      const target = resolve(dirname(file), spec.endsWith(".ts") ? spec : `${spec}.ts`);
      return loadTs(target);
    }
    return require(spec);
  };

  new Function("exports", "require", "module", "__filename", "__dirname", js)(
    mod.exports,
    localRequire,
    mod,
    file,
    dirname(file),
  );
  cache.set(file, mod.exports);
  return mod.exports;
}

const { zhPlayer, ZH_PLAYERS } = loadTs(join(ROOT, "lib", "zhPlayers.ts"));

const db = new DatabaseSync(DB_PATH, { readOnly: true });
const rows = db
  .prepare("SELECT name FROM players WHERE name IS NOT NULL AND trim(name) <> '' ORDER BY id")
  .all();
db.close();

let dictHits = 0;
let translitHits = 0;
let empty = 0;
let stillLatin = 0;
const fallbacks = [];

for (const { name } of rows) {
  const zh = zhPlayer(name, "zh");
  const isDict = Object.hasOwn(ZH_PLAYERS, name);
  if (isDict) {
    dictHits++;
  } else {
    translitHits++;
    if (!zh || !zh.trim()) empty++;
    else if (zh === name) stillLatin++;
    fallbacks.push(name);
  }
}

console.log(`DB: ${DB_PATH}`);
console.log(`players: ${rows.length}`);
console.log(`dictionary hit: ${dictHits}`);
console.log(`translit fallback: ${translitHits}`);
console.log(`still empty: ${empty}`);
console.log(`translit unchanged (Latin): ${stillLatin}`);

// 固定种子的 LCG，保证每次抽样可复现。
let seed = 20261112;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const picked = new Set();
while (picked.size < Math.min(40, rows.length)) {
  picked.add(Math.floor(random() * rows.length));
}

console.log("\n--- random 40 ---");
for (const index of [...picked].sort((a, b) => a - b)) {
  const { name } = rows[index];
  const tag = Object.hasOwn(ZH_PLAYERS, name) ? "dict" : "translit";
  console.log(`${name} -> ${zhPlayer(name, "zh")} [${tag}]`);
}

// 高频错例对照：方便人工快速复核，不参与覆盖率统计。
const SPOT = [
  ["Son Heung-min", "孙兴慜"],
  ["Federico Valverde", "巴尔韦德"],
  ["Rasmus Højlund", "霍伊伦"],
  ["Matheus Cunha", "库尼亚"],
  ["Khéphren Thuram-Ulien", "凯夫伦·图拉姆"],
  ["Mohamed Salah", "穆罕默德·萨拉赫"],
  ["Jahmai Simpson-Pusey", "贾迈·辛普森·普西"],
  ["Kylian Mbappé", "姆巴佩"],
];

console.log("\n--- spot checks (high-frequency) ---");
for (const [name, expected] of SPOT) {
  const actual = zhPlayer(name, "zh");
  console.log(`${actual === expected ? "PASS" : "FAIL"}  ${name} -> ${actual}  (expected: ${expected})`);
}

if (fallbacks.length > 0) {
  console.log("\n--- translit-only 10 (first by id) ---");
  for (const name of fallbacks.slice(0, 10)) {
    console.log(`${name} -> ${zhPlayer(name, "zh")}`);
  }
}