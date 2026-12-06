import { RightRail } from "@/components/layout/b2/RightRail";
import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";

import { ArticleImage } from "@/components/article/ArticleImage";
import { EmptyState } from "@/components/ui/States";
import {
  fetchArticle,
  fetchSinaArticle,
  isSinaUrl,
  newsKey,
  pickArticleTitle,
  restoreMissingVs,
  stripPromoParagraphs,
  usableListTitle,
} from "@/lib/article";
import { getArticle, upsertArticle } from "@/lib/db";
import type { ArticleRow } from "@/lib/db";
import {
  cleanBodyResidue,
  normalizeQuotes,
  translateArticle,
  translateParagraphs,
} from "@/lib/translate";
import { shortStarName } from "@/lib/starNames";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "新闻阅读",
  description: "站内阅读新闻正文，自动翻译为简体中文，并保留原文出处。",
};

/**
 * 正文翻译采用「每次访问推进一点」：总预算 8 s，命中的段落走缓存几乎零成本，
 * 剩余预算用于尚未翻译的段落；下次访问继续，长文最终可全中文。
 */
const BODY_BATCH = 8;
const BODY_BUDGET_MS = 8_000;
const MAX_SOURCE_CHARS = 60;
const MAX_TITLE_CHARS = 300;
const MAX_URL_CHARS = 2_000;

type SearchParams = {
  u?: string | string[];
  /** 中文资讯区块用 `?url=` 传原文地址，这里与 `u` 同义。 */
  url?: string | string[];
  s?: string | string[];
  t?: string | string[];
};

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parseBody(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.trim() !== "");
  } catch {
    return [];
  }
}

/** 只允许 http(s) 出现在 href，避免把 `javascript:` 之类拼进页面。 */
function originalHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * 逐批翻译正文。前 32 段、每 8 段一次调用，总预算 8 s；
 * 超时/失败/空译文都保留英文原文，返回数组与输入逐段对齐。
 */
async function translateBody(key: string, paragraphs: string[]): Promise<string[]> {
  const out = [...paragraphs];
  const started = Date.now();

  for (let offset = 0; offset < paragraphs.length; offset += BODY_BATCH) {
    if (Date.now() - started >= BODY_BUDGET_MS) break;

    const batch = paragraphs.slice(offset, offset + BODY_BATCH);
    const items = batch.map((text, i) => ({
      id: `${key}:p${offset + i}`,
      text,
    }));

    try {
      const translated = await translateParagraphs(items);
      batch.forEach((_, i) => {
        const zh = translated.get(items[i].id);
        if (zh) out[offset + i] = zh;
      });
    } catch {
      // translateParagraphs 内部已降级；这里再兜一层，绝不让整页失败。
    }
  }

  return out;
}

function ArticleBody({
  title,
  source,
  url,
  paragraphs,
  image,
  images,
}: {
  title: string;
  source: string;
  url: string;
  paragraphs: string[];
  /** 封面图地址（原图 URL，组件内再过 remoteImg）。 */
  image?: string | null;
  /** 正文配图地址（最多用前 2 张）。 */
  images?: string[];
}) {
  const href = originalHref(url);
  // 标题在页面入口统一选定（列表同源优先），这里只做引号规整。
  const heading = normalizeQuotes(title);
  // 旧缓存里可能残留半对引号和「博德/Glimt」「博德øya」这类机翻残渣，
  // 渲染前统一规整；新翻译在 cleanZh 里已经处理过，这里是幂等的兜底。
  const body = stripPromoParagraphs(paragraphs).map((text) =>
    shortStarName(normalizeQuotes(cleanBodyResidue(text))),
  );
  const pics = (images ?? []).filter((src) => Boolean(src)).slice(0, 2);

  // 配图插在第 2 段和第 4 段之后；正文不足时退到最后一个可用的位置。
  const picsAfter = (index: number): string[] =>
    pics.filter((_, order) => {
      const anchor = order === 0 ? 1 : 3;
      return Math.min(anchor, Math.max(body.length - 1, 0)) === index;
    });

  return (
    <div className="b2-article b2-rail-page">
      <div className="b2-article-head">
        <div className="b2-ph-kicker"><b>CH 02 · 阅读</b><span aria-hidden>·</span><i>看台 THE STAND</i></div>
        <Link href="/news" className="b2-article-back">← 返回新闻</Link>
        <p className="b2-article-src">来源：{source}</p>
        <h1 className="b2-article-h1">{heading}</h1>
      </div>
      {image ? <ArticleImage src={image} alt={heading} variant="cover" /> : null}

      {/* 正文：B 版阅读列，行高用 --b-read-lh，宽 46em 内 */}
      <div className="b2-article-body">
        {body.map((text, i) => (
          <Fragment key={i}>
            <p className="mb-5">{text}</p>
            {picsAfter(i).map((pic) => (
              <ArticleImage key={pic} src={pic} alt={heading} variant="body" />
            ))}
          </Fragment>
        ))}
      </div>

      <div className="b2-article-foot">
        <span>
          来源：
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline underline-offset-2"
              style={{ color: "var(--fm-ink-3)" }}
            >
              {source}
            </a>
          ) : (
            <span className="font-semibold" style={{ color: "var(--fm-ink-3)" }}>
              {source}
            </span>
          )}
        </span>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="fm-hit inline-flex items-center font-semibold"
            style={{ color: "var(--link)" }}
          >
            阅读原文 ↗
          </a>
        ) : null}
      </div>
      <RightRail
        title="阅读相关"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "世界新闻", href: "/news" },
          { label: "今日赛程", href: "/" },
          { label: "全部联赛", href: "/all-leagues" },
        ]}
      />
    </div>
  );
}

function ArticleFallback({
  title,
  source,
  url,
  message,
}: {
  title: string;
  source: string;
  url: string;
  message: string;
}) {
  const href = originalHref(url);
  const heading = normalizeQuotes(title);

  return (
    <div className="b2-article b2-rail-page">
      <div className="b2-article-head">
        <div className="b2-ph-kicker"><b>CH 02 · 阅读</b><span aria-hidden>·</span><i>看台 THE STAND</i></div>
        <Link href="/news" className="b2-article-back">← 返回新闻</Link>
        <p className="b2-article-src">来源：{source}</p>
        <h1 className="b2-article-h1">{heading}</h1>
      </div>

      <div
        className="mt-6 rounded-lg border"
        style={{ borderColor: "var(--fm-line)", background: "var(--fm-card)" }}
      >
        <EmptyState
          icon="!"
          className="py-10"
          title={message}
          hint="该新闻源可能限制自动抓取，或在当前网络下无法直连（例如 BBC 在国内不可达）。可点下方「阅读原文」在可访问的网络中查看。"
          action={
            href ? (
              /* 层外的 a { color: inherit } 会盖过 text-* 工具类，所以颜色写在 style 上 */
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="fm-press fm-hit-y inline-flex rounded-md px-4 py-2 fs-14 font-semibold"
                style={{ background: "var(--fm-ink)", color: "var(--fm-on-ink)" }}
              >
                阅读原文 ↗
              </a>
            ) : null
          }
        />
      </div>
      <RightRail
        title="阅读相关"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "世界新闻", href: "/news" },
          { label: "今日赛程", href: "/" },
          { label: "全部联赛", href: "/all-leagues" },
        ]}
      />
    </div>
  );
}

const CJK = /[\u3400-\u9fff]/;

/** 优先保留已有中文；本轮新翻出的中文覆盖英文；都没有则留英文。 */
function mergeBody(prev: string[], next: string[], en: string[]): string[] {
  return en.map((source, i) => {
    const fresh = next[i];
    if (fresh && CJK.test(fresh)) return fresh;
    const old = prev[i];
    if (old && CJK.test(old)) return old;
    return fresh || old || source;
  });
}

/**
 * 把列表同源标题回写到 articles.title_zh：带 `t` 的入口本来就用它当 H1，
 * 回写后“外部链接 / 预取 / 二次访问”这些没有 `t` 的场景也拿到同一句标题。
 */
function rememberListTitle(key: string, row: ArticleRow, listTitle: string): void {
  if (!listTitle || row.title_zh === listTitle) return;
  try {
    upsertArticle({
      key,
      url: row.url,
      source: row.source,
      title_en: row.title_en,
      title_zh: listTitle,
      body_en: row.body_en,
      body_zh: row.body_zh,
      image: row.image,
      images: row.images,
      fetched_at: row.fetched_at,
    });
  } catch {
    // 写库失败不影响本次阅读，下次带 `t` 访问会再写一次。
  }
}

function fromCache(
  row: ArticleRow,
  listTitle: string,
  fallbackTitle: string,
  fallbackSource: string,
) {
  const bodyZh = parseBody(row.body_zh);
  const bodyEn = parseBody(row.body_en);
  const paragraphs = bodyZh.length > 0 ? bodyZh : bodyEn;
  if (paragraphs.length === 0) return null;

  return (
    <ArticleBody
      title={pickArticleTitle(listTitle, row, fallbackTitle, row.url)}
      source={row.source || fallbackSource}
      url={row.url}
      paragraphs={paragraphs}
      image={row.image}
      images={parseBody(row.images)}
    />
  );
}

export default async function ArticlePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  const url = (first(params.u) || first(params.url)).trim().slice(0, MAX_URL_CHARS);
  const isSina = isSinaUrl(url);
  const source =
    first(params.s).trim().slice(0, MAX_SOURCE_CHARS) ||
    (isSina ? "新浪体育" : "FotMob");
  const rawTitle = first(params.t).trim().slice(0, MAX_TITLE_CHARS);
  const fallbackTitle = rawTitle || "新闻正文";
  // 列表链接里的 `t` 就是列表卡片上显示的那句标题（同源译文），详情页 H1
  // 逐字复用它，保证「列表标题 = 详情页 H1」；列表侧丢掉的 “vs” 由列表
  // 自己的修复接口/调用方处理，这里不擅自改写，避免两边又对不上。
  const listTitle = usableListTitle(rawTitle);
  const key = url ? newsKey(url) : "";

  if (!url) {
    return (
      <ArticleFallback
        title="链接无效"
        source={source}
        url=""
        message="缺少原文链接，无法读取正文"
      />
    );
  }

  const cached = getArticle(key);
  if (cached) {
    // 把列表同源标题写回缓存：二次访问 / 外部链接（没有 `t`）也能显示同一句标题。
    rememberListTitle(key, cached, listTitle);
    const bodyEn = parseBody(cached.body_en);
    const bodyZh = parseBody(cached.body_zh);
    // 新浪正文本来就是中文，不需要翻译，直接读缓存即可。
    const pending = !isSina && bodyEn.some((_, i) => !CJK.test(bodyZh[i] ?? ""));

    if (pending) {
      // 长文上次没翻完：用剩余预算继续翻，命中缓存的部分不耗时。
      const next = await translateBody(key, bodyEn);
      const merged = mergeBody(bodyZh, next, bodyEn);
      try {
        upsertArticle({
          key,
          url: cached.url,
          source: cached.source || source,
          title_en: cached.title_en || fallbackTitle,
          title_zh: listTitle || cached.title_zh || "",
          body_en: cached.body_en || JSON.stringify(bodyEn),
          body_zh: JSON.stringify(merged),
        });
      } catch {
        // 写库失败不影响本次阅读，下次访问继续尝试。
      }
      return (
        <ArticleBody
          title={pickArticleTitle(listTitle, cached, fallbackTitle, cached.url)}
          source={cached.source || source}
          url={cached.url}
          paragraphs={merged}
          image={cached.image}
          images={parseBody(cached.images)}
        />
      );
    }

    const view = fromCache(cached, listTitle, fallbackTitle, source);
    if (view) return view;
  }

  // 新浪体育：正文直出中文，抓下来即可阅读，不占用翻译预算。
  if (isSina) {
    const extracted = await fetchSinaArticle(url);
    if (!extracted) {
      return (
        <ArticleFallback
          title={listTitle || fallbackTitle}
          source={source}
          url={url}
          message="正文抓取失败，去原文阅读"
        />
      );
    }

    const paragraphs = extracted.paragraphs;
    const sinaTitle = (extracted.title || fallbackTitle).trim() || "新闻正文";
    // 列表同源标题优先，保证列表点进来的 H1 与列表卡片一致。
    const pageTitle = listTitle || sinaTitle;
    const sinaImages = extracted.images ?? [];

    try {
      upsertArticle({
        key,
        url,
        source,
        title_en: pageTitle,
        title_zh: pageTitle,
        body_en: JSON.stringify(paragraphs),
        body_zh: JSON.stringify(paragraphs),
        image: extracted.image ?? null,
        images: sinaImages.length > 0 ? JSON.stringify(sinaImages) : null,
      });
    } catch {
      // 写库失败不影响本次阅读，下次访问会重新抓取。
    }

    return (
      <ArticleBody
        title={pageTitle}
        source={source}
        url={url}
        paragraphs={paragraphs}
        image={extracted.image}
        images={sinaImages}
      />
    );
  }

  const fetched = await fetchArticle(url);
  if (!fetched) {
    return (
      <ArticleFallback
        title={listTitle || fallbackTitle}
        source={source}
        url={url}
        message="正文抓取失败，去原文阅读"
      />
    );
  }

  const bodyEn = fetched.paragraphs;
  const titleEn = (fetched.title || fallbackTitle).trim() || "新闻正文";
  const fetchedImages = fetched.images ?? [];

  // 整篇一次请求（同上下文 = 译名不分裂）：智谱主力出 JSON，失败自动降级 B 站。
  const articleTranslation = await translateArticle(
    { title: titleEn, paragraphs: bodyEn },
    { timeoutMs: 45_000 },
  ).catch(() => null);
  // 列表同源标题优先：能与列表卡片保持一致，避免两套机翻标题打架。
  const titleZh =
    listTitle || restoreMissingVs(articleTranslation?.title.trim() || titleEn, url);
  const bodyZh = articleTranslation?.paragraphs ?? bodyEn;

  try {
    upsertArticle({
      key,
      url,
      source,
      title_en: titleEn,
      title_zh: titleZh,
      body_en: JSON.stringify(bodyEn),
      body_zh: JSON.stringify(bodyZh),
      image: fetched.image ?? null,
      images: fetchedImages.length > 0 ? JSON.stringify(fetchedImages) : null,
    });
  } catch (err) {
    console.warn(
      `[article] 写入 articles 失败，本次仍可阅读：${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return (
    <ArticleBody
      title={titleZh}
      source={source}
      url={url}
      paragraphs={bodyZh}
      image={fetched.image}
      images={fetchedImages}
    />
  );
}