"use client";

import { useState } from "react";
import { relTime } from "@/lib/relTime";
import { useI18n } from "@/lib/i18n";
import { remoteImg } from "@/lib/imgSrc";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/States";

export interface NewsItem {
  id: string;
  imageUrl?: string;
  title: string;
  gmtTime: string;
  sourceStr?: string;
  sourceIconUrl?: string;
  page?: { url?: string };
}

/** 站内阅读页地址：上游相对路径补成 fotmob 绝对 URL，再整体 URL 编码。 */
export function articleHref(item: NewsItem): string {
  const raw = item.page?.url?.trim();
  if (!raw) return "https://www.fotmob.com";

  const url = /^https?:\/\//i.test(raw)
    ? raw
    : `https://www.fotmob.com${raw.startsWith("/") ? "" : "/"}${raw}`;
  const source = item.sourceStr?.trim() || "FotMob";
  const title = item.title?.trim() || "";

  return `/article?u=${encodeURIComponent(url)}&s=${encodeURIComponent(source)}&t=${encodeURIComponent(title)}`;
}

/** 新闻图集中在 images2.minutemediacdn.com / images.performgroup.com，统一走同源代理；失败时给纯色占位 */
function NewsImage({
  src,
  className,
  eager = false,
}: {
  src?: string;
  className: string;
  eager?: boolean;
}) {
  const [ok, setOk] = useState(true);
  const target = remoteImg(src);
  if (!target || !ok) {
    return (
      <div
        aria-hidden="true"
        className={`${className} grid place-items-center`}
        style={{ background: "linear-gradient(135deg, var(--fm-hover), var(--fm-line))" }}
      >
        <span
          className="fs-14 font-semibold uppercase tracking-[0.14em]"
          style={{ color: "var(--fm-ink-3)" }}
        >
          THE STAND
        </span>
      </div>
    );
  }
  return (
    <img
      src={target}
      alt=""
      referrerPolicy="no-referrer"
      loading={eager ? "eager" : "lazy"}
      onError={() => setOk(false)}
      className={`${className} object-cover`}
    />
  );
}

function Meta({ item, now }: { item: NewsItem; now: number }) {
  const { lang } = useI18n();
  return (
    // 来源/时间行用 ink-3：行悬停底（--fm-hover）上 ink-4 只有 4.39:1，ink-3 为 5.71:1
    <div className="flex items-center gap-1 fs-14" style={{ color: "var(--fm-ink-3)" }}>
      {item.sourceIconUrl ? (
        <img
          src={item.sourceIconUrl}
          alt=""
          width={12}
          height={12}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-3 w-3 rounded-sm"
        />
      ) : null}
      <span className="font-semibold" style={{ color: "var(--fm-ink-3)" }}>
        {item.sourceStr ?? "FotMob"}
      </span>
      <span aria-hidden="true">·</span>
      <span className="tabular-nums">{relTime(item.gmtTime, now, lang)}</span>
    </div>
  );
}

export function NewsFeed({
  initial,
  now,
  lang = "zh",
}: {
  initial: NewsItem[];
  now: number;
  /** 首屏用什么语言，加载更多就用什么语言，避免中文列表后面追加英文。 */
  lang?: string;
}) {
  const [items, setItems] = useState<NewsItem[]>(initial);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(initial.length < 20);
  const [error, setError] = useState(false);

  async function load(p: number) {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(`/api/fm/worldnews?lang=${lang}&page=${p}`);
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as NewsItem[];
      if (!Array.isArray(json) || json.length === 0) {
        setDone(true);
        return;
      }
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...json.filter((x) => !seen.has(x.id))];
      });
      setPage(p);
      if (json.length < 20) setDone(true);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  if (items.length === 0) {
    return (
      <EmptyState
        className="fm-fade"
        title="暂时拉不到头条"
        hint="上游新闻源（worldnews）本轮没有返回内容。"
        action={
          <button
            type="button"
            onClick={() => load(1)}
            disabled={loading}
            aria-busy={loading}
            className="fm-press fm-hit-y rounded-md bg-[var(--fm-ink)] px-4 py-2 fs-14 font-semibold text-[var(--fm-on-ink)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "重试中…" : "重新加载"}
          </button>
        }
      />
    );
  }

  const [hero, ...rest] = items;
  const heroHref = articleHref(hero);

  return (
    <div className="fm-fade pb-1">
      {/* 首条：大图卡片 */}
      <a
        href={heroHref}
        data-reveal
        className="fm-lift mx-3 mt-1 block overflow-hidden rounded-md border lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-stretch"
        style={{ borderColor: "var(--fm-line)" }}
      >
        <div className="aspect-video w-full overflow-hidden md:h-90 lg:h-full lg:min-h-70">
          <NewsImage src={hero.imageUrl} className="h-full w-full" eager />
        </div>
        <div className="flex flex-col justify-center p-3 lg:p-6">
          {/* fs-* 自带行高且压过 leading-*；标题多行，统一用 --lh-h3（1.35），桌面 20px 时不至于挤 */}
          <h2 className="fs-16 font-semibold lg:fs-20" style={{ lineHeight: "var(--lh-h3)" }}>
            {hero.title}
          </h2>
          <div className="mt-2 lg:mt-4">
            <Meta item={hero} now={now} />
          </div>
        </div>
      </a>

      {/* 其余：列表（桌面两列） */}
      <div className="mt-2 lg:grid lg:grid-cols-2 lg:gap-x-6 lg:px-3">
        {rest.map((n, i) => (
          <a
            key={n.id}
            href={articleHref(n)}
            data-reveal
            className="hv fm-focus-inset flex gap-3 border-b px-4 py-3 transition-colors hover:bg-hover lg:px-1"
            style={{ borderColor: "var(--fm-line-soft)", "--i": Math.min(i + 1, 10) } as React.CSSProperties}
          >
            <div className="h-16 w-24 shrink-0 overflow-hidden rounded-sm">
              <NewsImage src={n.imageUrl} className="h-full w-full" eager={i < 3} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <p className="line-clamp-2 fs-16 font-semibold">{n.title}</p>
              <Meta item={n} now={now} />
            </div>
          </a>
        ))}
      </div>

      <div className="px-4 py-3" aria-live="polite">
        {error ? (
          <button
            type="button"
            onClick={() => load(page + 1)}
            className="fm-press fm-hit-y h-control w-full rounded-md border fs-14 font-semibold"
            style={{ borderColor: "var(--fm-line)", color: "var(--fm-red-text)" }}
          >
            加载失败，点击重试
          </button>
        ) : done ? (
          <p className="py-1 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
            已显示全部 {items.length} 条
          </p>
        ) : (
          <Button
            variant="outline"
            onClick={() => load(page + 1)}
            disabled={loading}
            aria-busy={loading}
            className="fm-hit-y w-full fs-16 font-semibold text-brand-text"
          >
            {loading ? "加载中…" : "加载更多"}
          </Button>
        )}
      </div>
    </div>
  );
}
