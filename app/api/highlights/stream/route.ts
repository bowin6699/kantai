import type { HighlightStreamResult } from "@/lib/highlights";
import { resolveHighlightStream } from "@/lib/sources/hoofootStream";

/**
 * GET /api/highlights/stream?pageUrl=https://hoofoot.net/full-matches/…
 *
 * 比赛详情页「站内播放」的数据入口：把 hoofoot 详情页里的 `data-token` 视频 id
 * 解析成 Cloudflare Worker 代理的 HLS 主播放列表，前端用 hls.js 直接播放。
 *
 * 契约：
 *  - 缺 `pageUrl` → HTTP 400 + `{ok:false, reason:"missing_page_url"}`；
 *  - 其余一律 HTTP 200（`bad_page_url` / `no_proxy` / `fetch_failed` /
 *    `no_video` / `no_playable_variant` / `error` 都是正常降级结果，绝不让接口 500）；
 *  - 成功 `cache-control: private, max-age=3600`，失败 `no-store`；
 *  - 成功结果在模块内还有 30 天 SQLite 缓存，命中时不会请求外网。
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUCCESS_CACHE_CONTROL = "private, max-age=3600";
const FAILURE_CACHE_CONTROL = "no-store";

/** 统一的 JSON 响应（失败结果也走 200，响应头区分可缓存性）。 */
function jsonResponse(result: HighlightStreamResult, status = 200): Response {
  return new Response(JSON.stringify(result), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": result.ok
        ? SUCCESS_CACHE_CONTROL
        : FAILURE_CACHE_CONTROL,
    },
  });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const { searchParams } = new URL(request.url);
    const pageUrl = (searchParams.get("pageUrl") ?? "").trim();

    if (!pageUrl) {
      return jsonResponse({ ok: false, reason: "missing_page_url" }, 400);
    }

    const fresh = searchParams.get("refresh") === "1";
    const result = await resolveHighlightStream(pageUrl, { fresh });
    return jsonResponse(result);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[api/highlights/stream] failed: ${reason}`);
    return jsonResponse({ ok: false, reason: "error" });
  }
}
