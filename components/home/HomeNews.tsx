"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { NewsFeed, type NewsItem } from "@/components/extra/NewsFeed";
import { useI18n } from "@/lib/i18n";

/**
 * 首页新闻卡片区。
 *
 * 数据源与 `/news` 页**完全一致**：`/api/fm/worldnews?lang=<lang>&page=1`。
 * 不新开接口、不自造字段，直接复用 `NewsItem` 形状，保证首页与新闻页
 * 显示的是同一批内容。
 *
 * 卡片渲染复用 `NewsFeed`（`/news` 正在用的组件），重写一份只会让两个页面
 * 的新闻长得不一样。
 *
 * 首页是 `"use client"` 组件，所以这里用 effect 取数而不是 server component。
 */
const PREVIEW_COUNT = 4;

export function HomeNews({ lang }: { lang: string }) {
  const { t } = useI18n();
  const [items, setItems] = useState<NewsItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/fm/worldnews?lang=${lang}&page=1`);
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as NewsItem[] | { items?: NewsItem[] };
        const arr = Array.isArray(data) ? data : (data.items ?? []);
        if (cancelled) return;
        setItems(arr.filter((x) => x?.title).slice(0, PREVIEW_COUNT));
        // `now` 只在客户端设定，避免 SSR/CSR 时间差导致「几分钟前」抖动
        setNow(Date.now());
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lang]);

  // 取不到就整块不渲染，不留空标题
  if (failed || items.length === 0) return null;

  return (
    <section data-p8="home-news">
      {/* 标题行 44px（min-h-row）：「查看全部 →」的 fm-hit 44×44 命中区正好落在这一行里，
          不会盖到上方赛程卡片的最后一行或下方第一条新闻 */}
      <div className="flex min-h-row items-center justify-between gap-2 px-4">
        <h2 className="fs-14 font-semibold uppercase text-ink-4">
          {t("news")}
        </h2>
        <Link
          href="/news"
          data-p8="home-news-all"
          className="link-more fm-hit shrink-0"
        >
          {t("viewAll")} →
        </Link>
      </div>
      <NewsFeed initial={items} now={now} lang={lang} />
    </section>
  );
}