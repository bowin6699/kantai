import type { MetadataRoute } from "next";

/**
 * 站点地图：只列稳定的入口页（首页、五大联赛、球队检索页、列表页）。
 * 比赛/球员/球队详情由站内链接自然发现，避免 sitemap 过大。
 */
const BASE = "https://kantai.bwin369.fun";

const TOP_LEAGUES: Array<[number, string]> = [
  [47, "英超"],
  [87, "西甲"],
  [54, "意甲"],
  [55, "德甲"],
  [53, "法甲"],
  [42, "欧冠"],
  [44, "欧联"],
  [73, "欧协联"],
];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const pages: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, lastModified: now, changeFrequency: "hourly", priority: 1 },
    { url: `${BASE}/news`, lastModified: now, changeFrequency: "hourly", priority: 0.8 },
    { url: `${BASE}/transfers`, lastModified: now, changeFrequency: "hourly", priority: 0.7 },
    { url: `${BASE}/all-leagues`, lastModified: now, changeFrequency: "daily", priority: 0.7 },
    { url: `${BASE}/tv-guide`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    { url: `${BASE}/fifaranking`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${BASE}/rumours`, lastModified: now, changeFrequency: "hourly", priority: 0.5 },
    { url: `${BASE}/best-rated`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${BASE}/faq`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];
  for (const [id] of TOP_LEAGUES) {
    pages.push({ url: `${BASE}/leagues/${id}/overview`, lastModified: now, changeFrequency: "hourly", priority: 0.6 });
    pages.push({ url: `${BASE}/leagues/${id}/fixtures`, lastModified: now, changeFrequency: "hourly", priority: 0.5 });
    pages.push({ url: `${BASE}/leagues/${id}/table`, lastModified: now, changeFrequency: "daily", priority: 0.5 });
  }
  return pages;
}
