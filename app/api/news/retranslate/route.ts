import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { translateArticle } from "@/lib/translate";

export const dynamic = "force-dynamic";

/**
 * 本机专用：把数据库里的新闻用智谱主力通道重译一遍（覆盖 title_zh / body_zh）。
 *
 * 只允许 127.0.0.1 / localhost 调用（生产由 crontab 或运维脚本触发），
 * 不对外暴露、不接受外部改写。配合 `scripts/retranslate-recent.sh` 使用。
 *
 * 参数
 *  - `limit`  本次重译篇数（默认 5，最大 20）
 *  - `offset` 从最新第几篇开始（默认 0）
 *  - `key`    只重译指定的一篇（sha1，用于抽检复核）
 *  - `dry=1`  只返回新旧对照，不写库
 */
interface ArticleRowLite {
  key: string;
  url: string;
  source: string;
  title_en: string | null;
  title_zh: string | null;
  body_en: string | null;
}

interface RetranslateItem {
  key: string;
  titleEn: string;
  titleBefore: string;
  titleAfter: string;
  provider: string;
  ms: number;
  changed: boolean;
  failed?: boolean;
}

function localRequest(request: Request): boolean {
  const host = request.headers.get("host") ?? "";
  if (host.startsWith("127.0.0.1") || host.startsWith("localhost")) return true;
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  return forwarded.split(",")[0]?.trim() === "127.0.0.1";
}

function parseArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** 重译单篇；失败时返回 failed 项而不是抛错（批量不被一篇拖垮）。 */
async function retranslateOne(
  db: ReturnType<typeof getDb>,
  row: ArticleRowLite,
  dry: boolean,
): Promise<RetranslateItem> {
  const titleEn = (row.title_en ?? "").trim();
  const bodyEn = parseArray(row.body_en);

  if (!titleEn && bodyEn.length === 0) {
    return {
      key: row.key,
      titleEn,
      titleBefore: row.title_zh ?? "",
      titleAfter: "",
      provider: "none",
      ms: 0,
      changed: false,
      failed: true,
    };
  }

  const result = await translateArticle(
    { title: titleEn, paragraphs: bodyEn },
    { timeoutMs: 60_000 },
  ).catch(() => null);

  if (!result) {
    return {
      key: row.key,
      titleEn,
      titleBefore: row.title_zh ?? "",
      titleAfter: "",
      provider: "none",
      ms: 0,
      changed: false,
      failed: true,
    };
  }

  const titleAfter = result.title.trim();
  const changed = titleAfter !== (row.title_zh ?? "");

  if (!dry) {
    try {
      db.prepare(`UPDATE articles SET title_zh = ?, body_zh = ? WHERE key = ?`).run(
        titleAfter || (row.title_zh ?? ""),
        JSON.stringify(result.paragraphs),
        row.key,
      );
    } catch {
      return {
        key: row.key,
        titleEn,
        titleBefore: row.title_zh ?? "",
        titleAfter,
        provider: result.provider,
        ms: result.ms,
        changed,
        failed: true,
      };
    }
  }

  return {
    key: row.key,
    titleEn,
    titleBefore: row.title_zh ?? "",
    titleAfter,
    provider: result.provider,
    ms: result.ms,
    changed,
  };
}

export async function GET(request: Request) {
  if (!localRequest(request)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const limit = Math.min(20, Math.max(1, Number(searchParams.get("limit") ?? 5) || 5));
  const offset = Math.max(0, Number(searchParams.get("offset") ?? 0) || 0);
  const dry = searchParams.get("dry") === "1";
  const singleKey = (searchParams.get("key") ?? "").trim();

  const db = getDb();

  if (singleKey) {
    const row = db
      .prepare(
        `SELECT key, url, source, title_en, title_zh, body_en
           FROM articles
          WHERE key = ?`,
      )
      .get(singleKey) as ArticleRowLite | undefined;
    if (!row) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    const item = await retranslateOne(db, row, dry);
    return NextResponse.json({
      ok: true,
      done: true,
      nextOffset: offset + 1,
      scanned: 1,
      retranslated: item.changed && !item.failed ? 1 : 0,
      failed: item.failed ? 1 : 0,
      dry,
      items: [item],
    });
  }

  const rows = db
    .prepare(
      `SELECT key, url, source, title_en, title_zh, body_en
         FROM articles
        ORDER BY fetched_at DESC
        LIMIT ? OFFSET ?`,
    )
    .all(limit, offset) as unknown as ArticleRowLite[];

  if (rows.length === 0) {
    return NextResponse.json({ ok: true, done: true, retranslated: 0, items: [] });
  }

  const items: RetranslateItem[] = [];
  for (const row of rows) {
    items.push(await retranslateOne(db, row, dry));
    // 礼貌限速：连续请求智谱也留出空档。
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  return NextResponse.json({
    ok: true,
    done: rows.length < limit,
    nextOffset: offset + rows.length,
    scanned: rows.length,
    retranslated: dry ? 0 : items.filter((i) => i.changed && !i.failed).length,
    failed: items.filter((i) => i.failed).length,
    dry,
    items,
  });
}
