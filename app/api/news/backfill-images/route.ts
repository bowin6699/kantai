import { NextResponse } from "next/server";

import { fetchArticle, fetchSinaArticle, isSinaUrl } from "@/lib/article";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * 一次性补图任务：把历史已缓存、但 image 为空的老文章回源补抓封面/配图。
 * 只允许本机调用（部署后在服务器上 curl 127.0.0.1:3100 触发），公网返回 403。
 *
 * GET /api/news/backfill-images?limit=40&cursor=
 *   → { scanned, updated, failed, nextCursor, done }
 */
type Row = { key: string; url: string | null };

function localRequest(request: Request): boolean {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  return host.startsWith("127.0.0.1") || host.startsWith("localhost");
}

export async function GET(request: Request) {
  if (!localRequest(request)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 30), 1), 200);
  const cursor = url.searchParams.get("cursor") ?? "";

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT key, url FROM articles
       WHERE (image IS NULL OR image = '') AND url IS NOT NULL AND url <> '' AND key > ?
       ORDER BY key LIMIT ?`,
    )
    .all(cursor, limit) as Row[];

  let updated = 0;
  let failed = 0;

  for (const row of rows) {
    const target = row.url as string;
    try {
      const article = isSinaUrl(target)
        ? await fetchSinaArticle(target)
        : await fetchArticle(target);
      const image = article?.image ?? null;
      const images = article?.images?.length ? JSON.stringify(article.images) : null;
      if (image || images) {
        db.prepare(
          `UPDATE articles SET image = COALESCE(?, image), images = COALESCE(?, images) WHERE key = ?`,
        ).run(image, images, row.key);
        updated += 1;
      }
    } catch {
      failed += 1;
    }
    // 回源限速，避免触发上游 429
    await new Promise((r) => setTimeout(r, 350));
  }

  const nextCursor = rows.length ? rows[rows.length - 1].key : "";
  return NextResponse.json({
    scanned: rows.length,
    updated,
    failed,
    nextCursor,
    done: rows.length < limit,
  });
}
