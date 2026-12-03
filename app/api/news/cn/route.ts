import { NextResponse } from "next/server";

import { fetchSinaNews } from "@/lib/sources/sina";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 48;

const CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=600";

function parseLimit(raw: string | null): number {
  if (!raw) return DEFAULT_LIMIT;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(parsed, MAX_LIMIT);
}

/**
 * 中文足球资讯（新浪体育）。
 * 上游挂了也返回 200 + 空数组：区块降级成「暂时没有中文资讯」，不阻塞页面。
 */
export async function GET(request: Request) {
  const limit = parseLimit(new URL(request.url).searchParams.get("limit"));

  try {
    const items = await fetchSinaNews(limit);
    return NextResponse.json(
      { items },
      { headers: { "Cache-Control": CACHE_CONTROL } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[api/news/cn] 获取中文资讯失败：${message}`);
    return NextResponse.json(
      { items: [] },
      { headers: { "Cache-Control": CACHE_CONTROL } },
    );
  }
}
