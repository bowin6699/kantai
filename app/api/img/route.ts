import {
  fetchAndCache,
  IMAGE_CACHE_CONTROL,
  isCacheableImageUrl,
} from "@/lib/imageCache";

/**
 * GET /api/img?u=<encodeURIComponent(absolute FotMob image URL)>
 *
 * Same-origin, disk-cached image proxy. Only https URLs on fotmob.com (or a
 * subdomain) are accepted; everything else is a 400. Upstream failures are a
 * 502 — nothing is written to the cache in that case.
 *
 * `&nf=1`（no-fallback，只由队徽 `teamLogo()` 带上）表示调用方需要真实的失败
 * 信号：上游 4xx/空 body 时回 404 而不是那张透明的 200 占位 SVG，否则
 * `<img>` 的 onError 永远不触发，页面上只会留下一个看不见的空框。
 * 该分支的失败响应一律 `no-store`，避免把一次偶发失败缓存 7 天。
 *
 * Debugging: `curl -sD - -o /dev/null "http://localhost:3000/api/img?u=…"`
 * reports `X-Image-Cache: HIT|MISS` alongside the normal headers.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const target = params.get("u");
  const noFallback = params.get("nf") === "1";

  if (!target || !isCacheableImageUrl(target)) {
    return new Response("invalid image url", {
      status: 400,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  try {
    const image = await fetchAndCache(target);
    return new Response(image.body, {
      status: 200,
      headers: {
        "Content-Type": image.contentType,
        "Content-Length": String(image.size),
        "Cache-Control": IMAGE_CACHE_CONTROL,
        "X-Image-Cache": image.cached ? "HIT" : "MISS",
        "X-Content-Type-Options": "nosniff",
        // SVGs are user-influenced content from a third party: never let a
        // direct navigation execute scripts or load subresources.
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const missing =
      /upstream responded (40\d|41\d)/i.test(reason) || /empty response body/i.test(reason);

    // 队徽路径（nf=1）：必须给浏览器一个真实的失败状态。
    if (noFallback) {
      if (!missing) console.warn(`[api/img] 502 for ${target}: ${reason}`);
      return new Response(missing ? "image not found" : "image fetch failed", {
        status: missing ? 404 : 502,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          // 失败状态绝不缓存：上游恢复后下一次刷新必须能重新拉取。
          "Cache-Control": "no-store, max-age=0",
          "X-Image-Cache": missing ? "MISSING" : "ERROR",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    // 上游对已经不存在的联赛徽标/老队徽会直接 403/404（例如 leaguelogo/941125.png）。
    // 这类「图确实没有」的情况不要给浏览器 502（会显示成裂图，而且每次刷新都重试），
    // 统一回一个中性占位图并让它进浏览器缓存。
    if (missing) {
      return new Response(PLACEHOLDER_SVG, {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": IMAGE_CACHE_CONTROL,
          "X-Image-Cache": "MISSING",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
        },
      });
    }
    console.warn(`[api/img] 502 for ${target}: ${reason}`);
    return new Response("image fetch failed", {
      status: 502,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
}

/**
 * 占位图：比赛区里只当「没有徽标」用，所以刻意做得很轻（浅灰圆角方块 + 球），
 * 在浅色/深色主题下都不刺眼。
 */
// 无图时的占位：透明底 + 灰球线稿。早期用浅灰实心方块，在深色主题下会亮成一块白斑，
// 所以改成透明背景、只用中灰描边，明暗两套主题都能融入。
const PLACEHOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><g fill="none" stroke="#9aa3b2" stroke-width="2.6" opacity="0.5"><circle cx="32" cy="32" r="21"/><path d="M32 19.5l9.4 6.8-3.6 11h-11.6l-3.6-11z" fill="#9aa3b2" stroke="none" opacity="0.8"/><path d="M32 19.5V11M23.4 37.3l-7.6 5.6M40.6 37.3l7.6 5.6"/></g></svg>`;