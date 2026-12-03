import { NextResponse, type NextRequest } from "next/server";

/**
 * Round 35：球员页 404 的「提前判定」。
 *
 * 背景：`app/players/[id]/loading.tsx` 让点击球员后立刻出现骨架屏，但
 * `loading.tsx` 会在页面组件运行前把骨架流式刷给浏览器 —— 等页面里再抛
 * `notFound()` 时 HTTP 状态已经定成 200（软 404），SEO 与回归门禁都会退化。
 * Next 16 没有「让 metadata 阻塞首屏」的开关，因此把**格式层面**就能判定为
 * 非法的 id（非整数、≤0、超出上游真实 id 量级）放到 middleware 里拦掉：
 * middleware 在渲染前执行，可以直接返回真正的 404。
 *
 * 说明：这里只拦「不可能存在」的 id（真实 FotMob 球员 id 均远小于 5,000,000），
 * 不查数据库，因此不会误伤尚未镜像进本地库的合法新球员；合法 id 原样放行，
 * 页面仍按老逻辑去上游校验。
 */
const MAX_PLAUSIBLE_PLAYER_ID = 5_000_000;

function notFoundResponse(): NextResponse {
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>页面不存在 — 看台 THE STAND</title>
<style>
  html,body{margin:0;min-height:100%;background:#f5f7fa;color:#1a1f2c;
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif}
  @media (prefers-color-scheme: dark){html,body{background:#0f131a;color:#f0f4f8}}
  main{max-width:560px;margin:0 auto;padding:18vh 24px;text-align:center}
  h1{font-size:26px;margin:0 0 10px;letter-spacing:-0.01em}
  p{margin:0 0 22px;color:#647084;font-size:14px;line-height:1.7}
  @media (prefers-color-scheme: dark){p{color:#8e9bae}}
  a{display:inline-block;padding:9px 22px;border-radius:999px;background:#3a76d8;color:#fff;
    font-size:14px;font-weight:600;text-decoration:none}
</style></head><body><main>
  <h1>找不到这名球员</h1>
  <p>链接里的球员编号无效或不存在。你可以回到首页继续浏览比赛。</p>
  <a href="/">返回首页</a>
</main></body></html>`;
  return new NextResponse(html, {
    status: 404,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
    },
  });
}

export function proxy(request: NextRequest) {
  const match = /^\/players\/([^/]+)/.exec(request.nextUrl.pathname);
  if (match) {
    let raw = match[1];
    try {
      raw = decodeURIComponent(raw);
    } catch {
      // 畸形的百分号编码（如 %E0%A4%A）直接 404，避免抛 URIError 变 500
      return notFoundResponse();
    }
    // 只接受纯十进制数字，避免 Number("1e3"/"0x10"/"005") 之类的宽松解析
    if (!/^\d{1,9}$/.test(raw)) return notFoundResponse();
    const id = Number(raw);
    if (id <= 0 || id > MAX_PLAUSIBLE_PLAYER_ID) return notFoundResponse();
  }
  return NextResponse.next();
}

export const config = {
  // 只拦球员页，其他路由零开销
  matcher: ["/players/:path*"],
};
