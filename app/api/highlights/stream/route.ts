import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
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

/**
 * ?refresh=1 的兜底：hoofoot 详情页的视频 token 现在只在浏览器里过 Turnstile 后才出现，
 * Node 侧抓 HTML 拿不到（reason=no_video）。播放端点「重试播放」或 HLS 遇到 403 时，
 * 就在这里按需拉起仓库自带的 headless 解析器重新取一批视频 id，然后再读 SQLite 缓存。
 *
 * 约束：同一 pageUrl 并发只起一个浏览器；同一页 60s 内不重复拉起，避免被重复点击打爆。
 */
const RESOLVER_SCRIPT = join(process.cwd(), "scripts", "resolve-highlight-streams.mjs");
const CHROMIUM_CANDIDATES = [
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
];
const inFlight = new Map<string, Promise<void>>();
const lastSpawnAt = new Map<string, number>();

function hasChromium(): boolean {
  return CHROMIUM_CANDIDATES.some((path) => existsSync(path));
}

async function resolveInBrowser(pageUrl: string): Promise<void> {
  const running = inFlight.get(pageUrl);
  if (running) return running;
  const last = lastSpawnAt.get(pageUrl) ?? 0;
  if (Date.now() - last < 60_000) return;

  lastSpawnAt.set(pageUrl, Date.now());
  const task = new Promise<void>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      resolve();
    };
    try {
      const child = spawn(
        process.execPath,
        [
          RESOLVER_SCRIPT,
          "--force",
          "--page-url",
          pageUrl,
          "--limit",
          "1",
          "--timeout-sec",
          "60",
        ],
        { cwd: process.cwd(), env: process.env, stdio: "ignore" },
      );
      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          /* 忽略：进程可能已退出 */
        }
        finish();
      }, 90_000);
      child.on("exit", () => {
        clearTimeout(timer);
        finish();
      });
      child.on("error", () => {
        clearTimeout(timer);
        finish();
      });
    } catch {
      finish();
    }
  }).finally(() => {
    inFlight.delete(pageUrl);
  });

  inFlight.set(pageUrl, task);
  return task;
}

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
    if (!fresh) {
      return jsonResponse(await resolveHighlightStream(pageUrl));
    }

    // 先试 Node 侧直抓（源站偶尔不设挑战时最快）；拿不到视频按钮再回退到浏览器解析。
    const direct = await resolveHighlightStream(pageUrl, { fresh: true });
    if (direct.ok) return jsonResponse(direct);

    if (direct.reason === "no_video" && hasChromium()) {
      await resolveInBrowser(pageUrl);
      return jsonResponse(await resolveHighlightStream(pageUrl));
    }
    return jsonResponse(direct);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[api/highlights/stream] failed: ${reason}`);
    return jsonResponse({ ok: false, reason: "error" });
  }
}
