"use client";

import { RightRail } from "@/components/layout/b2/RightRail";
import { useCallback, useEffect, useId, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { articleHref } from "@/components/extra/NewsFeed";
import type { SinaNewsItem } from "@/lib/sources/sina";
import { remoteImg } from "@/lib/imgSrc";
import { NewsThumb } from "@/components/news/NewsThumb";
import { EmptyState, ErrorState } from "@/components/ui/States";
// 新闻列表页 B「控制台」皮肤（b2-news- 前缀，只作用于本页；颜色全走 app/b-console.css 的 --b-* 令牌）
import "./b-news.css";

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

/**
 * 行式列表骨架：版式与真实行一致（序号列 + 16:9 图位 + 两行标题 + 来源行），
 * 加载完成时不跳动。image=false 时不画图位（新浪区块的行同样可能没有图）。
 */
function NewsRowSkeleton({ image, label }: { image: boolean; label: string }) {
  return (
    <div role="status" aria-busy="true" className="b2-news-skel">
      <span className="sr-only">{label}</span>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} aria-hidden="true" className="b2-news-skel-row">
          <span className="fm-skeleton b2-news-skel-idx" />
          {image ? <span className="fm-skeleton b2-news-skel-thumb" /> : null}
          <span className="b2-news-skel-lines">
            <i className="fm-skeleton" />
            <i className="fm-skeleton" />
            <i className="fm-skeleton" />
          </span>
        </div>
      ))}
    </div>
  );
}

/** 中文足球资讯（新浪体育）：独立抓取，失败只影响本区块。 */
function SinaNewsSection({ lang }: { lang: string }) {
  const headingId = useId();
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
  const zh = lang === "zh";

  return (
    <section className="b2-news-panel b2-news-panel-sina" aria-labelledby={headingId}>
      <div className="b2-news-ph">
        <span className="b2-news-src">SRC 02</span>
        <h2 id={headingId}>{zh ? "中文足球资讯 · 新浪体育" : "Chinese football · Sina Sports"}</h2>
        <span className="b2-news-meta">{zh ? "站内阅读" : "IN-APP"}</span>
      </div>

      {loading ? (
        <NewsRowSkeleton image={false} label={zh ? "加载中" : "Loading"} />
      ) : list.length === 0 ? (
        <EmptyState compact className="b2-news-state" title="暂时没有中文资讯" />
      ) : (
        <div className="b2-news-list fm-fade">
          {list.map((item, i) => (
            <a
              key={item.id}
              data-reveal
              href={sinaHref(item)}
              className="b2-news-row group"
              style={{ "--i": Math.min(i, 12) } as React.CSSProperties}
            >
              <span className="b2-news-idx" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              {remoteImg(item.image) ? (
                <span className="b2-news-thumb">
                  <NewsThumb src={remoteImg(item.image)} eager={i < 6} />
                </span>
              ) : null}
              <span className="b2-news-body">
                <span className="b2-news-title">{item.title}</span>
                <span className="b2-news-sub">
                  <span className="b2-news-srcname">{item.source}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.channel}</span>
                  {item.publishedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="b2-news-num">{sinaDate(item.publishedAt, lang)}</span>
                    </>
                  )}
                </span>
              </span>
              <span className="b2-news-go" aria-hidden="true">
                →
              </span>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

export default function NewsPage() {
  const { t, lang } = useI18n();
  const worldHeadingId = useId();
  const [items, setItems] = useState<NewsItem[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);
  /** 首屏请求失败：显示错误态 + 重试（只影响展示，请求逻辑不变） */
  const [failed, setFailed] = useState(false);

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
    setFailed(false);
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
      if (p === 1) setFailed(true);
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

  const zh = lang === "zh";
  /** 来源数：只数真实拿到的 sourceStr（没有数据时 KPI 行整行不渲染）。 */
  const sources = new Set(items.map((n) => n.sourceStr).filter(Boolean)).size;

  return (
    <div className="fm-page md:mt-4 b2-page b2-news b2-rail-page">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 02</b>
            <i aria-hidden="true">·</i>
            <span>{zh ? "新闻频道" : "NEWS"}</span>
            <i className="b2-news-hide-sm" aria-hidden="true">
              ·
            </i>
            <span className="b2-news-hide-sm">{zh ? "世界足球" : "WORLD FOOTBALL"}</span>
          </p>
          <h1>{t("newsFeed")}</h1>
          <p className="b2-ph-sub">
            {zh
              ? "FotMob 世界新闻，标题为中文意译；点开走站内阅读页，保留原文出处。下方另有新浪体育中文源。"
              : "World football headlines from FotMob. Headlines open in the in-app reader with the original source kept."}
          </p>
        </div>

        {items.length > 0 ? (
          <div className="b2-ph-kpis">
            <div className="b2-ph-kpi">
              <small>{zh ? "已载入" : "Loaded"}</small>
              <strong>{items.length}</strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "来源" : "Sources"}</small>
              <strong>{sources || "—"}</strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "最新" : "Latest"}</small>
              <strong>{ago(items[0].gmtTime, lang)}</strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "页码" : "Page"}</small>
              <strong>P{page}</strong>
            </div>
          </div>
        ) : null}
      </header>

      <div className="b2-news-grid">
        <section className="b2-news-panel" aria-labelledby={worldHeadingId}>
          <div className="b2-news-ph">
            <span className="b2-news-src">SRC 01</span>
            <h2 id={worldHeadingId}>{zh ? "世界足球 · 英文源" : "World football · English sources"}</h2>
            <span className="b2-news-meta">
              {done ? (zh ? "已到底" : "END") : zh ? "可续载" : "MORE"}
            </span>
          </div>

          {loading && items.length === 0 ? (
            <NewsRowSkeleton image label={t("loading")} />
          ) : items.length === 0 && failed ? (
            <ErrorState
              compact
              className="b2-news-state"
              onRetry={() => {
                setPage(1);
                setDone(false);
                // 返回 Promise：ErrorState 在重试期间自动 disabled + aria-busy +「正在重试…」
                return load(1);
              }}
            />
          ) : items.length === 0 ? (
            <EmptyState compact className="b2-news-state" title={t("noData")} />
          ) : (
            <div className="fm-fade">
              <div className="b2-news-list">
                {items.map((n, i) => (
                  <a key={n.id} href={articleHref(n)} className="b2-news-row group">
                    <span className="b2-news-idx" aria-hidden="true">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="b2-news-thumb">
                      {remoteImg(n.imageUrl) ? (
                        <NewsThumb src={remoteImg(n.imageUrl)} eager={i < 6} />
                      ) : (
                        <NewsThumb src="" />
                      )}
                    </span>
                    <span className="b2-news-body">
                      <span className="b2-news-title">{n.title}</span>
                      <span className="b2-news-sub">
                        {n.sourceIconUrl && (
                          <img
                            src={n.sourceIconUrl}
                            alt=""
                            width={12}
                            height={12}
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <span className="b2-news-srcname">{n.sourceStr}</span>
                        <span aria-hidden="true">·</span>
                        <span className="b2-news-num">{ago(n.gmtTime, lang)}</span>
                      </span>
                    </span>
                    <span className="b2-news-go" aria-hidden="true">
                      →
                    </span>
                  </a>
                ))}
              </div>

              {!done && (
                <div className="b2-news-more">
                  <button
                    type="button"
                    onClick={() => {
                      const next = page + 1;
                      setPage(next);
                      load(next);
                    }}
                    disabled={loading}
                    aria-busy={loading}
                    className="b2-news-more-btn"
                  >
                    {loading ? t("loading") : t("showMore")}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        <SinaNewsSection lang={lang} />
      <RightRail
        title="来源与口径"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "世界足球", value: "英文源" },
          { label: "新浪体育", value: "中文源" },
          { label: "转会流", href: "/transfers" },
          { label: "全部联赛", href: "/all-leagues" },
        ]}
        more={[{ href: "/", label: "今日赛程" }]}
      />
      </div>
    </div>
  );
}
