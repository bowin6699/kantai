import { NextResponse } from "next/server";

import { fetchArticle, newsKey } from "@/lib/article";
import { getArticle, upsertArticle } from "@/lib/db";
import { prewarmTeamSummaries } from "@/lib/hotTeams";
import type { PrewarmStats } from "@/lib/hotTeams";
import { translateArticle, translateParagraphs } from "@/lib/translate";
import { isReachableNewsItem } from "@/lib/newsFilter";
import { pollPendingHighlights } from "@/lib/sources/hoofoot";
import type { HighlightPollStats } from "@/lib/sources/hoofoot";

export const dynamic = "force-dynamic";

/**
 * 新闻预取：把首页/新闻页会展示的资讯正文提前抓取、翻译并落库，
 * 用户点开时直接读本地缓存，不再依赖上游实时可达。
 *
 * 只允许本机调用（服务器 cron 走 127.0.0.1:3100），公网访问返回 403，
 * 避免被当成免费的抓取/翻译接口。
 */
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const MAX_ITEMS = 40;
const MAX_PAGES = 3;
const PER_ARTICLE_MS = 12_000;
const BATCH = 8;

const CJK = /[\u3400-\u9fff]/;

type NewsItem = {
  id?: string;
  title?: string;
  sourceStr?: string;
  page?: { url?: string };
};

function localRequest(request: Request): boolean {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  return host.startsWith("127.0.0.1") || host.startsWith("localhost");
}

async function worldnewsPages(): Promise<NewsItem[]> {
  const out: NewsItem[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    try {
      const res = await fetch(
        `https://www.fotmob.com/api/worldnews?lang=en&page=${page}`,
        { headers: { "User-Agent": UA, Referer: "https://www.fotmob.com/" }, cache: "no-store" },
      );
      if (!res.ok) break;
      const json: unknown = await res.json();
      if (!Array.isArray(json) || json.length === 0) break;
      for (const raw of json) {
        if (raw && typeof raw === "object") out.push(raw as NewsItem);
      }
    } catch {
      break;
    }
  }
  return out;
}

function absoluteUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://www.fotmob.com${value.startsWith("/") ? "" : "/"}${value}`;
}

function parseJsonArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

async function translateArticleBody(key: string, paragraphs: string[]): Promise<string[]> {
  const out = [...paragraphs];
  const deadline = Date.now() + PER_ARTICLE_MS;

  for (let offset = 0; offset < paragraphs.length; offset += BATCH) {
    if (Date.now() >= deadline) break;
    const slice = paragraphs.slice(offset, offset + BATCH);
    const items = slice.map((text, i) => ({ id: `${key}:p${offset + i}`, text }));
    try {
      const map = await translateParagraphs(items);
      slice.forEach((_, i) => {
        const zh = map.get(items[i].id);
        if (zh) out[offset + i] = zh;
      });
    } catch {
      break;
    }
  }
  return out;
}

export async function GET(request: Request) {
  if (!localRequest(request)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const started = Date.now();
  const items = await worldnewsPages();
  let fetched = 0;
  let cached = 0;
  let failed = 0;
  let translated = 0;

  for (const item of items) {
    if (fetched + cached + failed >= MAX_ITEMS) break;
    if (Date.now() - started > 100_000) break;

    if (!isReachableNewsItem(item)) continue;
    const url = absoluteUrl(item.page?.url);
    if (!url) continue;
    const key = newsKey(url);

    const existing = getArticle(key);
    if (existing) {
      const bodyEn = parseJsonArray(existing.body_en);
      const bodyZh = parseJsonArray(existing.body_zh);
      if (bodyEn.length > 0 && bodyEn.every((_, i) => CJK.test(bodyZh[i] ?? ""))) {
        cached += 1;
        continue;
      }
      // 已有部分译文：继续翻完再存，失败也不覆盖旧内容。
      const next = await translateArticleBody(key, bodyEn);
      const merged = bodyEn.map((en, i) => (CJK.test(next[i] ?? "") ? next[i] : bodyZh[i] ?? en));
      try {
        upsertArticle({
          key,
          url: existing.url,
          source: existing.source,
          title_en: existing.title_en,
          title_zh: existing.title_zh,
          body_en: existing.body_en,
          body_zh: JSON.stringify(merged),
        });
        translated += 1;
      } catch {
        failed += 1;
      }
      continue;
    }

    const article = await fetchArticle(url);
    if (!article) {
      failed += 1;
      continue;
    }

    const titleEn = (article.title || item.title || "新闻正文").trim();
    const source = (item.sourceStr || "FotMob").trim().slice(0, 60);
    // 整篇一次请求：同上下文翻译标题与正文，译名不会分裂。
    const articleTranslation = await translateArticle(
      { title: titleEn, paragraphs: article.paragraphs },
      { timeoutMs: 60_000 },
    ).catch(() => null);
    const titleZh = articleTranslation?.title.trim() || "";
    const bodyZh = articleTranslation?.paragraphs ?? article.paragraphs;

    try {
      upsertArticle({
        key,
        url,
        source,
        title_en: titleEn,
        title_zh: titleZh,
        body_en: JSON.stringify(article.paragraphs),
        body_zh: JSON.stringify(bodyZh),
        image: article.image ?? null,
        images: article.images?.length ? JSON.stringify(article.images) : null,
      });
      fetched += 1;
    } catch {
      failed += 1;
    }
  }

  // Round 41-B：新闻预取之后，再预热热门球队「每日摘要」的整批上下文翻译。
  // cron 总预算是 100s：新闻扫描已接近 80s 时直接跳过，避免把请求拖过 cron 超时；
  // 预热自身还有 12s 内部预算，且永不抛错（失败只记 failed）。
  // Round 43：集锦负缓存主动轮询（比赛结束后 24h 内每小时一次，复用 hoofoot 同一
  // 缓存读写路径）。自身 8s 预算且永不抛错。放在 Round 41-B 摘要预热之前执行，
  // 避免被较慢的预热挤掉（两者门禁同为 ≤80s，本段预算更小、成本更低）。
  // limit=120：cron 每 20 分钟一轮 → 稳态可覆盖 360 场/小时，远高于 24h 窗口内实测
  // 候选量（生产 4 场）；仍受 8s 预算截断保护。
  let highlights: HighlightPollStats | null = null;
  if (Date.now() - started <= 80_000) {
    highlights = await pollPendingHighlights({
      budgetMs: 8_000,
      limit: 120,
    }).catch(() => null);
  }

  // Round 41-B：新闻预取之后，再预热热门球队「每日摘要」的整批上下文翻译。
  // cron 总预算是 100s：新闻扫描已接近 80s 时直接跳过，避免把请求拖过 cron 超时；
  // 预热自身还有 12s 内部预算，且永不抛错（失败只记 failed）。
  let prewarm: PrewarmStats | null = null;
  if (Date.now() - started <= 80_000) {
    prewarm = await prewarmTeamSummaries({ budgetMs: 12_000 }).catch(() => null);
  }

  return NextResponse.json({
    ok: true,
    scanned: items.length,
    fetched,
    translated,
    cached,
    failed,
    elapsedMs: Date.now() - started,
    prewarm,
    highlights,
  });
}
