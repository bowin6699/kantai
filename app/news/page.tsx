"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { articleHref } from "@/components/extra/NewsFeed";
import type { SinaNewsItem } from "@/lib/sources/sina";
import { remoteImg } from "@/lib/imgSrc";
import { NewsThumb } from "@/components/news/NewsThumb";

interface NewsItem {
  id: string;
  imageUrl?: string;
  title: string;
  gmtTime: string;
  sourceStr?: string;
  sourceIconUrl?: string;
  page?: { url?: string };
}

interface TitleFixResult {
  titles?: Record<string, string>;
}

/** 世界新闻接口给的是相对路径（/embed/news/…），补成原文绝对地址。 */
function pageUrlOf(item: NewsItem): string {
  const raw = (item.page?.url ?? "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://www.fotmob.com${raw.startsWith("/") ? raw : `/${raw}`}`;
}

function ago(iso: string, lang: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return lang === "zh" ? `${mins} 分钟前` : `${mins}m ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return lang === "zh" ? `${h} 小时前` : `${h}h ago`;
  const d = Math.floor(h / 24);
  return lang === "zh" ? `${d} 天前` : `${d}d ago`;
}

const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** 新浪列表只有日期（YYYY-MM-DD），没有更细的时间。 */
function sinaDate(value: string, lang: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (lang === "zh") return `${month}月${day}日`;
  return `${MONTHS_EN[month - 1] ?? match[2]} ${day}`;
}

/** 中文资讯统一走站内 /article 阅读页（服务端抓正文、不跳外站）。 */
function sinaHref(item: SinaNewsItem): string {
  const query = [
    `url=${encodeURIComponent(item.url)}`,
    `s=${encodeURIComponent(item.source)}`,
    `t=${encodeURIComponent(item.title)}`,
  ].join("&");
  return `/article?${query}`;
}

/** 中文足球资讯（新浪体育）：独立抓取，失败只影响本区块。 */
function SinaNewsSection({ lang }: { lang: string }) {
  const [items, setItems] = useState<SinaNewsItem[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/news/cn?limit=24");
        const json = (await res.json()) as { items?: SinaNewsItem[] };
        if (cancelled) return;
        setItems(Array.isArray(json.items) ? json.items : []);
      } catch {
        if (!cancelled) setItems([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const list = items ?? [];
  const loading = items === null;

  return (
    <div className="fm-glass mt-3 md:mt-4 md:rounded-[10px]">
      <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
        <h2 className="fs-16 font-semibold">
          {lang === "zh" ? "中文足球资讯 · 新浪体育" : "Chinese football news · Sina Sports"}
        </h2>
        <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
          {lang === "zh" ? "站内阅读全文" : "Read in-app"}
        </span>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="flex flex-col gap-2 rounded-[12px] border p-3"
              style={{ borderColor: "var(--fm-line)", background: "var(--fm-card)" }}
            >
              <div className="fm-skeleton h-4 w-full" />
              <div className="fm-skeleton h-4 w-4/5" />
              <div className="fm-skeleton h-3 w-24" />
            </div>
          ))}
        </div>
      ) : list.length === 0 ? (
        <p
          className="px-4 py-12 text-center fs-14"
          style={{ color: "var(--fm-ink-4)" }}
        >
          暂时没有中文资讯
        </p>
      ) : (
        <div className="fm-fade grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((item, i) => (
            <a
              key={item.id}
              data-reveal
              href={sinaHref(item)}
              className="hv group flex flex-col overflow-hidden rounded-[12px] border transition-shadow hover:shadow-[var(--fm-shadow-lg)]"
              style={{
                borderColor: "var(--fm-line)",
                background: "var(--fm-card)",
                "--i": Math.min(i, 12),
              } as React.CSSProperties}
            >
              {remoteImg(item.image) && (
                <div
                  className="relative aspect-[16/9] w-full overflow-hidden"
                  style={{ background: "var(--fm-hover)" }}
                >
                  <NewsThumb src={remoteImg(item.image)} eager={i < 6} />
                </div>
              )}
              <div className="flex flex-1 flex-col gap-2 p-3">
                <p className="line-clamp-3 fs-16 font-semibold leading-[1.4]">
                  {item.title}
                </p>
                <p
                  className="mt-auto flex items-center gap-1.5 fs-14"
                  style={{ color: "var(--fm-ink-4)" }}
                >
                  <span className="font-semibold">{item.source}</span>
                  <span>·</span>
                  <span>{item.channel}</span>
                  {item.publishedAt && (
                    <>
                      <span>·</span>
                      <span>{sinaDate(item.publishedAt, lang)}</span>
                    </>
                  )}
                </p>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export default function NewsPage() {
  const { t, lang } = useI18n();
  const [items, setItems] = useState<NewsItem[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);

  /**
   * 列表标题里的 “A vs B” 偶尔被逐条机翻吞掉（「布鲁日利物浦」）。
   * 交给服务端用队名词典补回：修好的标题既用于显示，也用于 articleHref
   * 的 `t` 参数，保证点进去的详情页 H1 与列表标题是同一句。
   *
   * 在渲染前 await：标题和链接一次性就是对的，不会先闪一版缺 vs 的标题。
   * 接口失败只是返回空表，列表照常显示原机翻标题。
   */
  const repairTitles = useCallback(
    async (batch: NewsItem[]): Promise<Record<string, string>> => {
      if (lang !== "zh" || batch.length === 0) return {};
      try {
        const res = await fetch("/api/news/title-fix", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            items: batch.map((n) => ({
              id: n.id,
              title: n.title,
              url: pageUrlOf(n),
            })),
          }),
          cache: "no-store",
        });
        if (!res.ok) return {};
        const json = (await res.json()) as TitleFixResult;
        return json.titles ?? {};
      } catch {
        return {};
      }
    },
    [lang],
  );

  const load = useCallback(async (p: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/fm/worldnews?lang=${lang}&page=${p}`);
      const json = (await res.json()) as NewsItem[];
      if (!Array.isArray(json) || json.length === 0) {
        setDone(true);
      } else {
        const fixed = await repairTitles(json);
        const next =
          Object.keys(fixed).length === 0
            ? json
            : json.map((n) => {
                const title = fixed[n.id];
                return typeof title === "string" && title !== n.title
                  ? { ...n, title }
                  : n;
              });
        setItems((prev) => (p === 1 ? next : [...prev, ...next]));
      }
    } catch {
      setDone(true);
    } finally {
      setLoading(false);
    }
  }, [lang, repairTitles]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // 让出微任务再重置：避免在 effect 同步阶段 setState（react-hooks 规则）。
      await Promise.resolve();
      if (cancelled) return;
      setPage(1);
      setDone(false);
      setItems([]);
      await load(1);
    })();
    return () => {
      cancelled = true;
    };
  }, [lang, load]);

  return (
    <div className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5">
      <div
        className="fm-glass md:rounded-[10px]"
      >
        <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
          <h1 className="fs-16 font-semibold">{t("newsFeed")}</h1>
          <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
            {lang === "zh" ? "中文意译 · 点开看原文" : "English sources"}
          </span>
        </div>

        {loading && items.length === 0 ? (
          <div className="px-3 pb-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex gap-3 py-3">
                <div className="fm-skeleton h-16 w-24 shrink-0 rounded-lg" />
                <div className="flex flex-1 flex-col gap-2 py-1">
                  <div className="fm-skeleton h-3.5 w-full" />
                  <div className="fm-skeleton h-3.5 w-2/3" />
                  <div className="fm-skeleton h-2.5 w-20" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="px-4 py-16 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
            {t("noData")}
          </p>
        ) : (
          <div className="fm-fade">
            <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((n, i) => (
                <a
                  key={n.id}
                  href={articleHref(n)}
                  className="group flex flex-col overflow-hidden rounded-[12px] border transition-shadow hover:shadow-[var(--fm-shadow-lg)]"
                  style={{
                    borderColor: "var(--fm-line)",
                    background: "var(--fm-card)",
                  }}
                >
                  <div
                    className="relative aspect-[16/9] w-full overflow-hidden"
                    style={{ background: "var(--fm-hover)" }}
                  >
                    {remoteImg(n.imageUrl) ? (
                      <NewsThumb src={remoteImg(n.imageUrl)} eager={i < 6} />
                    ) : (
                      <NewsThumb src="" />
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <p className="line-clamp-3 fs-16 font-semibold leading-[1.4]">
                      {n.title}
                    </p>
                    <p
                      className="mt-auto flex items-center gap-1.5 fs-14"
                      style={{ color: "var(--fm-ink-4)" }}
                    >
                      {n.sourceIconUrl && (
                        <img
                          src={n.sourceIconUrl}
                          alt=""
                          width={12}
                          height={12}
                          className="h-3 w-3 rounded-sm"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <span className="font-semibold">{n.sourceStr}</span>
                      <span>·</span>
                      <span>{ago(n.gmtTime, lang)}</span>
                    </p>
                  </div>
                </a>
              ))}
            </div>

            {!done && (
              <button
                onClick={() => {
                  const next = page + 1;
                  setPage(next);
                  load(next);
                }}
                disabled={loading}
                className="mx-3 mb-3 w-[calc(100%-1.5rem)] rounded-[10px] border py-2.5 fs-14 font-semibold transition-colors hover:bg-[var(--fm-hover)] disabled:opacity-50"
                style={{ borderColor: "var(--fm-line)", color: "var(--color-brand)" }}
              >
                {loading ? t("loading") : t("showMore")}
              </button>
            )}
          </div>
        )}
      </div>

      <SinaNewsSection lang={lang} />
    </div>
  );
}
