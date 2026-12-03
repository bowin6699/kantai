// 把 crawl-name-dict.mjs 抓到的英文队名/赛事名译为中文，输出 lib/zhNames.generated.json。
// 两阶段：批量 JSON（靠回显键名对齐）→ 单条重试（彻底避免错位）。
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const IN = ".data/names-to-translate.json";
const CACHE = ".data/name-zh.json";
const OUT = "lib/zhNames.generated.json";
const URL_ = process.env.INDEX_TRANSLATE_URL || "https://index-translate.bilibili.com/v1/chat/completions";
const BATCH = Number(process.env.DICT_BATCH || 12);
const CONC = Number(process.env.DICT_CONC || 5);
const LIMIT = Number(process.env.DICT_LIMIT || 0);

const src = JSON.parse(readFileSync(IN, "utf8"));
const zh = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : { t: {}, l: {} };
zh.t ??= {};
zh.l ??= {};

const SYS_T = `你是资深中文足球编辑。把英文足球俱乐部名译成中文常用叫法：城市/人名按通行音译，FC/CF/SC/CD 缩写省略，数字保留（1860 München=>慕尼黑1860），优先简短常用名（1. FC Nürnberg=>纽伦堡）。输出 JSON 对象：键必须逐字复制输入的英文原名，值是中文名。不要输出其它文字。`;
const SYS_L = `你是资深中文足球编辑。把英文赛事名译成中文常用叫法（Austrian Cup=>奥地利杯、Qualification=>预选赛）。输出 JSON 对象：键必须逐字复制输入的英文原名，值是中文名。不要输出其它文字。`;

function valid(v) {
  let s = String(v ?? "").replace(/[。；;，,]$/, "").trim();
  s = s.replace(/\b[A-Za-z]{1,4}\b/g, "").replace(/\s{2,}/g, " ").trim();
  if (!s || s.length > 24) return "";
  if (!/[\u4e00-\u9fff]/.test(s)) return "";
  if (/[A-Za-z]{3,}/.test(s)) return "";
  return s;
}

async function call(messages, maxTokens = 1200) {
  const body = { model: "Index-Translate-2B", temperature: 0.05, max_tokens: maxTokens, messages };
  const r = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error(String(r.status));
  const j = await r.json();
  return j.choices?.[0]?.message?.content || "";
}

function pairsOf(text) {
  const clean = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  const out = {};
  for (const m of clean.matchAll(/"([^"]{2,90})"\s*[,:]\s*"([^"]{1,40})"/g)) {
    const v = valid(m[2]);
    if (v) out[m[1].trim()] = v;
  }
  return out;
}

async function batchTranslate(names, kind) {
  const text = await call([
    { role: "system", content: kind === "t" ? SYS_T : SYS_L },
    { role: "user", content: JSON.stringify(names) },
  ]);
  return pairsOf(text);
}

async function singleTranslate(name, kind) {
  const sys = kind === "t"
    ? "把英文足球俱乐部名译成中文常用叫法（城市/人名通行音译，FC 等缩写省略，优先简短常用名）。只输出中文名，不要解释。"
    : "把英文足球赛事名译成中文常用叫法。只输出中文名，不要解释。";
  let text = await call([{ role: "system", content: sys }, { role: "user", content: name }], 60);
  let v = valid(text.split(/\n/).pop());
  if (!v) { text = await call([{ role: "system", content: sys }, { role: "user", content: name }], 60); v = valid(text.split(/\n/).pop()); }
  return v;
}

async function run(kind, list) {
  const todo = list.filter((n) => !zh[kind][n]);
  const rest = LIMIT ? todo.slice(0, LIMIT) : todo;
  console.log(kind, "singles", rest.length);
  let j = 0;
  async function sw() {
    while (j < rest.length) {
      const n = rest[j++];
      try { const v = await singleTranslate(n, kind); if (v) zh[kind][n] = v; } catch {}
      if (j % 50 === 0) { writeFileSync(CACHE, JSON.stringify(zh)); console.log(kind, "single", j, "/", rest.length, "have", Object.keys(zh[kind]).length); }
    }
  }
  await Promise.all(Array.from({ length: CONC }, sw));
  console.log(kind, "done have", Object.keys(zh[kind]).length);
}

await run("t", src.teams);
await run("l", src.leagues);
writeFileSync(CACHE, JSON.stringify(zh));
writeFileSync(OUT, JSON.stringify({ teams: zh.t, leagues: zh.l }, null, 1) + "\n");
console.log("WROTE", OUT, Object.keys(zh.t).length, Object.keys(zh.l).length);
