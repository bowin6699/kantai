/**
 * 电视转播地区。
 *
 * 上游 `data/tvguide?country=` 收 ISO 3166-1 alpha-2（两位），传 `CHN`/`GBR` 这类三位码一律返回空。
 * 下面的清单是 2026-11-18 逐个实测有数据的地区（TW/DK/SA/AE/QA/EG 实测为空，没有列进来）：
 * 中国大陆 72 场、香港 73、日本 205、英国 189、美国 253、西班牙 288、巴西 212… 且每个地区都带频道名。
 */
export interface TvRegion {
  code: string;
  zh: string;
  en: string;
  group: "asia" | "europe" | "america" | "oceania" | "africa";
}

export const TV_REGIONS: TvRegion[] = [
  { code: "CN", zh: "中国大陆", en: "Mainland China", group: "asia" },
  { code: "HK", zh: "中国香港", en: "Hong Kong", group: "asia" },
  { code: "JP", zh: "日本", en: "Japan", group: "asia" },
  { code: "KR", zh: "韩国", en: "South Korea", group: "asia" },
  { code: "SG", zh: "新加坡", en: "Singapore", group: "asia" },
  { code: "MY", zh: "马来西亚", en: "Malaysia", group: "asia" },
  { code: "TH", zh: "泰国", en: "Thailand", group: "asia" },
  { code: "ID", zh: "印度尼西亚", en: "Indonesia", group: "asia" },
  { code: "IN", zh: "印度", en: "India", group: "asia" },

  { code: "GB", zh: "英国", en: "United Kingdom", group: "europe" },
  { code: "IE", zh: "爱尔兰", en: "Ireland", group: "europe" },
  { code: "ES", zh: "西班牙", en: "Spain", group: "europe" },
  { code: "PT", zh: "葡萄牙", en: "Portugal", group: "europe" },
  { code: "FR", zh: "法国", en: "France", group: "europe" },
  { code: "DE", zh: "德国", en: "Germany", group: "europe" },
  { code: "IT", zh: "意大利", en: "Italy", group: "europe" },
  { code: "NL", zh: "荷兰", en: "Netherlands", group: "europe" },
  { code: "BE", zh: "比利时", en: "Belgium", group: "europe" },
  { code: "CH", zh: "瑞士", en: "Switzerland", group: "europe" },
  { code: "AT", zh: "奥地利", en: "Austria", group: "europe" },
  { code: "SE", zh: "瑞典", en: "Sweden", group: "europe" },
  { code: "NO", zh: "挪威", en: "Norway", group: "europe" },
  { code: "FI", zh: "芬兰", en: "Finland", group: "europe" },
  { code: "PL", zh: "波兰", en: "Poland", group: "europe" },
  { code: "CZ", zh: "捷克", en: "Czechia", group: "europe" },
  { code: "GR", zh: "希腊", en: "Greece", group: "europe" },
  { code: "TR", zh: "土耳其", en: "Turkey", group: "europe" },
  { code: "RU", zh: "俄罗斯", en: "Russia", group: "europe" },
  { code: "UA", zh: "乌克兰", en: "Ukraine", group: "europe" },

  { code: "US", zh: "美国", en: "United States", group: "america" },
  { code: "CA", zh: "加拿大", en: "Canada", group: "america" },
  { code: "MX", zh: "墨西哥", en: "Mexico", group: "america" },
  { code: "BR", zh: "巴西", en: "Brazil", group: "america" },
  { code: "AR", zh: "阿根廷", en: "Argentina", group: "america" },
  { code: "CL", zh: "智利", en: "Chile", group: "america" },
  { code: "CO", zh: "哥伦比亚", en: "Colombia", group: "america" },
  { code: "PE", zh: "秘鲁", en: "Peru", group: "america" },

  { code: "AU", zh: "澳大利亚", en: "Australia", group: "oceania" },
  { code: "NZ", zh: "新西兰", en: "New Zealand", group: "oceania" },

  { code: "ZA", zh: "南非", en: "South Africa", group: "africa" },
  { code: "NG", zh: "尼日利亚", en: "Nigeria", group: "africa" },
  { code: "MA", zh: "摩洛哥", en: "Morocco", group: "africa" },
  { code: "IL", zh: "以色列", en: "Israel", group: "africa" },
];

export const TV_GROUP_LABEL: Record<TvRegion["group"], { zh: string; en: string }> = {
  asia: { zh: "亚洲", en: "Asia" },
  europe: { zh: "欧洲", en: "Europe" },
  america: { zh: "美洲", en: "Americas" },
  oceania: { zh: "大洋洲", en: "Oceania" },
  africa: { zh: "非洲 / 中东", en: "Africa & Middle East" },
};

/** 常用地区：放在顶部一排快捷按钮里，其余走下拉。 */
export const TV_QUICK_CODES = ["CN", "HK", "GB", "US", "ES", "JP", "BR", "DE"];

export const TV_REGION_KEY = "of:tv-region";

export function tvRegion(code: string): TvRegion | undefined {
  return TV_REGIONS.find((r) => r.code === code);
}

export function tvRegionName(code: string, lang: string): string {
  const r = tvRegion(code);
  if (!r) return code;
  return lang === "zh" ? r.zh : r.en;
}
