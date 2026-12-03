/**
 * 电视台 / 流媒体名中文化。
 *
 * 上游 `data/tvguide` 的 `channels[].name` 是全球各地区的转播商，
 * 实测 10 个地区共 274 个不同的名字。这里做两件事：
 *
 * 1. 中国大陆/香港能看到的几家给固定中文名（用户主要看这个）；
 * 2. 其余按「品牌保持原文 + 地区/语言词转中文」处理：
 *    `DAZN Deutschland` → `DAZN 德国`、`Disney+ (UK)` → `Disney+ 英国`、
 *    `beIN SPORTS en Español` → `beIN SPORTS 西语`。
 *    品牌名不硬译（`Sky Sports` 译成「天空体育」反而认不出来，中文媒体里也常写原文）。
 */

const EXACT: Record<string, string> = {
  // 中国大陆
  Migu: "咪咕视频",
  "Migu Video": "咪咕视频",
  iQiyi: "爱奇艺体育",
  IQIYI: "爱奇艺体育",
  Kball: "K球",
  "CCTV-5": "CCTV-5",
  "CCTV-5+": "CCTV-5+",
  "CCTV5": "CCTV-5",
  // 中国香港
  "Now Player": "Now TV",
  "Now TV": "Now TV",
  "M Plus Live": "M+ Live",
  "HOY TV": "HOY TV",
  // 常见「无频道」占位
  "Canal por confirmar": "频道待定",
  "TBC": "待定",
  "Replay": "回放",
};

const WORD: [RegExp, string][] = [
  [/\bDeutschland\b/gi, "德国"],
  [/\bItalia\b/gi, "意大利"],
  [/\bespañol\b/gi, "西语"],
  [/en Español/gi, "西语"],
  [/\bEspañol\b/gi, "西语"],
  [/\bInt\.?\b/gi, "国际"],
  [/\bonline\b/gi, "线上"],
];

const CODE: Record<string, string> = {
  UK: "英国",
  US: "美国",
  FR: "法国",
  DE: "德国",
  IT: "意大利",
  ES: "西班牙",
  JP: "日本",
  BR: "巴西",
  HK: "香港",
  CN: "中国大陆",
  MX: "墨西哥",
  CA: "加拿大",
  AU: "澳大利亚",
  IE: "爱尔兰",
  PT: "葡萄牙",
  NL: "荷兰",
  AR: "阿根廷",
  ROI: "爱尔兰",
  Int: "国际",
  NZ: "新西兰",
  NO: "挪威",
  SE: "瑞典",
  DK: "丹麦",
  FI: "芬兰",
  BE: "比利时",
  CH: "瑞士",
  AT: "奥地利",
  PL: "波兰",
  CZ: "捷克",
  GR: "希腊",
  TR: "土耳其",
  RU: "俄罗斯",
  UA: "乌克兰",
  ZA: "南非",
  NG: "尼日利亚",
  MA: "摩洛哥",
  IL: "以色列",
  SG: "新加坡",
  MY: "马来西亚",
  TH: "泰国",
  ID: "印尼",
  IN: "印度",
  KR: "韩国",
  CL: "智利",
  CO: "哥伦比亚",
  PE: "秘鲁",
};

/** 结尾的地区代码：`Premier Sports 2 UK` → `Premier Sports 2 英国`（带括号的走上面那条） */
const TRAILING_CODE = /\s(UK|US|NZ|AU|ROI|CA|IE|NO|SE|DK|FI|NL|BE|CH|AT|PL|CZ|GR|TR|RU|UA|ZA|NG|MA|IL|SG|MY|TH|ID|IN|KR|CL|CO|PE)$/i;

export function zhChannel(name: string | undefined, lang?: string): string {
  const n = (name ?? "").trim();
  if (!n) return "";
  if (lang === "en") return n;
  const exact = EXACT[n] ?? EXACT[n.toLowerCase()];
  if (exact) return exact;

  let out = n;
  // `Disney+ (UK)` / `DAZN.com (FR)` / `NIFL TV (UK/ROI)`
  out = out.replace(/\(([A-Za-z]{2}(?:\s*\/\s*[A-Za-z]{2})?)\)\s*$/, (_m, codes: string) => {
    const zh = codes
      .split("/")
      .map((c) => CODE[c.trim()] ?? CODE[c.trim().toUpperCase()] ?? c.trim())
      .filter(Boolean)
      .join("/");
    return zh ? ` ${zh}` : "";
  });
  out = out.replace(TRAILING_CODE, (m, code: string) => {
    const zh = CODE[code.toUpperCase()];
    return zh ? ` ${zh}` : m;
  });
  for (const [re, to] of WORD) out = out.replace(re, to);
  // `Sky Sports+ app` 之类保留原文即可，只清多余空格
  return out.replace(/\s{2,}/g, " ").trim();
}
