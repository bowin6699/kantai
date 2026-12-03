/**
 * 比赛热区 SVG 适配器（只写 lib 层，由主代理接线）。
 *
 * 背景：上游 2026-11 把比赛详情里的 heatmap 坐标删掉了（球员页
 * `firstSeasonStats.heatmap.coordinates`、比赛详情里的球员热区都不再下发），
 * 页面上原本的热区图因此没有数据。实测 fotmob 这个「转发」接口仍在返回整场 SVG：
 *
 *   GET https://www.fotmob.com/api/data/heatmap/match/{matchId}/heatmaps
 *       ?heatmapUrl=https%3A%2F%2Fpub.fotmob.com%2Fprod%2Fdb%2Fapi%2Fheatmap%2Fmatch%2F{matchId}
 *   → { template, players, lastModified }（2026-11 实测 200 / 71KB）
 *
 * 两个坑（都已实测）：
 *  1. 直接访问 `pub.fotmob.com` 返回 400，必须走 fotmob 的转发接口；
 *  2. 必须带浏览器 User-Agent 和 `Referer: https://www.fotmob.com/`，否则 403/被拒。
 *
 * 响应结构（实测）：
 *  - template：完整 `<svg viewBox="0 0 105 68">…{{circles__placeholder}}…</svg>`；
 *  - players：`{ "p517052": "<circle …/><circle …/>" }` —— **只有内部圆形标记，没有
 *    `<svg>` 外壳**（渲染时用 template 的 viewBox，把片段塞进占位符即可）；
 *  - lastModified：`"Sun, 08 Nov 2026 22:39:32 GMT"`。
 *
 * 只有 fotmob 的正整数 matchId 有热区；ESPN 备用源的负数 id 直接返回 null，不发请求。
 */

import { signedHeaders } from "@/lib/fotmobXmas";

const FM_HEATMAP_BASE = "https://www.fotmob.com/api/data/heatmap/match";
const PUB_HEATMAP_BASE = "https://pub.fotmob.com/prod/db/api/heatmap/match";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TIMEOUT_MS = 15_000;
/** 比赛结束后热区基本不再变化；10 分钟缓存足够，也避免重复拉 70KB。 */
const CACHE_TTL_MS = 10 * 60_000;

interface HeatmapData {
  players: Record<string, string>;
  updated: string;
  /** 完整 `<svg viewBox="0 0 105 68">…{{circles__placeholder}}…</svg>`；渲染时把占位符替换成某球员的圆圈片段。 */
  template: string;
}

/** matchId → 缓存（只缓存成功结果；失败下次重试）。 */
const cache = new Map<string, { at: number; data: HeatmapData }>();

/* -------------------------- fotmob 转发接口响应 -------------------------- */

interface HeatmapResponse {
  template?: unknown;
  players?: unknown;
  lastModified?: unknown;
}

/* ------------------------------- 取数 ------------------------------- */

/**
 * 取一场比赛的全部球员热区 SVG（fotmob 正整数 matchId）。
 *
 * 成功返回 `{ players, updated }`；matchId 非法（非正整数，如 ESPN 的负数 id）、
 * 上游无数据或任何异常都返回 null，**从不抛错**。
 * 10 分钟内重复调用命中内存缓存。
 */
export async function getMatchHeatmaps(
  matchId: string | number,
): Promise<{ players: Record<string, string>; updated: string; template: string } | null> {
  // 只接受正整数：ESPN 备用源的比赛 id 是负数（-espnId），不能拿来请求 fotmob。
  const id = typeof matchId === "number" ? matchId : Number(matchId);
  if (!Number.isInteger(id) || id <= 0) return null;

  const cacheKey = String(id);
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;

  let data: HeatmapData | null = null;
  try {
    const heatmapUrl = `${PUB_HEATMAP_BASE}/${id}`;
    const url = `${FM_HEATMAP_BASE}/${id}/heatmaps?heatmapUrl=${encodeURIComponent(heatmapUrl)}`;
    // 上游 /api/data/* 已加 x-mas 签名门禁；签名由 lib/fotmobXmas 统一注入（从不抛错）。
    const signed = await signedHeaders(url);
    const res = await fetch(url, {
      headers: {
        ...signed,
        "User-Agent": UA,
        Referer: "https://www.fotmob.com/",
        Accept: "application/json, text/plain, */*",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`fotmob heatmap HTTP ${res.status}`);

    const json = (await res.json()) as HeatmapResponse;
    const rawPlayers = json.players;
    if (!rawPlayers || typeof rawPlayers !== "object" || Array.isArray(rawPlayers)) {
      throw new Error("fotmob heatmap 响应缺少 players");
    }

    const players: Record<string, string> = {};
    for (const [playerId, svg] of Object.entries(rawPlayers as Record<string, unknown>)) {
      if (typeof svg === "string" && svg.trim()) players[playerId] = svg;
    }
    // 上游对没有热区的场次会返回 404；偶尔 200 但 players 为空，同样视为无数据。
    if (Object.keys(players).length === 0) return null;

    data = {
      players,
      updated: typeof json.lastModified === "string" ? json.lastModified : "",
      template: typeof json.template === "string" ? json.template : "",
    };
  } catch (err) {
    console.warn(
      `[sources/heatmap] fotmob 热区取数失败，降级为无热区（matchId=${id}）:`,
      err instanceof Error ? err.message : String(err),
    );
    data = null;
  }

  if (!data) return null;
  cache.set(cacheKey, { at: Date.now(), data });
  return data;
}

/* ---------------------------- SVG 解析辅助 ---------------------------- */

const SVG_RE = /<svg\b([^>]*)>([\s\S]*?)<\/svg>/i;
const VIEWBOX_RE = /\bviewBox\s*=\s*["']([^"']+)["']/i;
/** players 里的片段都以这些标签开头；用于「没有 <svg> 外壳」的兼容分支。 */
const SVG_FRAGMENT_RE = /^\s*<(?:circle|ellipse|path|rect|line|polyline|polygon|g|defs)\b/i;

/**
 * 拆出 SVG 的 `viewBox` 与 `<svg …>` / `</svg>` 之间的内部标记，供前端套自己的配色渲染。
 *
 * - 完整 SVG（如 template）：`{ viewBox: "0 0 105 68", inner: "<defs>…</defs><g …>…</g>" }`；
 * - players 里的值是「内部片段」（只有 `<circle>` 等，没有 `<svg>` 外壳）：同样兼容，
 *   此时 `viewBox` 返回空串，`inner` 即片段本身，渲染时套 template 的 viewBox；
 * - 空串 / 非 SVG 文本返回 null。
 */
export function extractSvgInner(svg: string): { viewBox: string; inner: string } | null {
  if (typeof svg !== "string") return null;
  const source = svg.trim();
  if (!source) return null;

  const match = SVG_RE.exec(source);
  if (match) {
    const viewBox = VIEWBOX_RE.exec(match[1]);
    return { viewBox: viewBox ? viewBox[1] : "", inner: match[2] };
  }

  if (SVG_FRAGMENT_RE.test(source)) {
    return { viewBox: "", inner: source };
  }

  return null;
}
