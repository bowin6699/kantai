import type { Metadata } from "next";
import { fm } from "@/lib/fotmob";
import { PageHead, PageShell } from "@/components/extra/Shell";
import { NewsFeed, type NewsItem } from "@/components/extra/NewsFeed";
import { localizeNews } from "@/lib/translate";

export const metadata: Metadata = {
  title: "头条新闻 — 国际足球要闻",
  description: "国际足球头条：转会、伤病、赛前赛后要闻，来源含 SI、Sky Sports 等英文媒体。",
};

export default async function TopNewsPage() {
  let items: NewsItem[] = [];

  try {
    const data = await fm<NewsItem[]>("worldnews?lang=en&page=1", { revalidate: 120 });
    const raw = Array.isArray(data) ? data : [];
    // 站点新闻以中文为主：SSR 阶段直接走翻译缓存，未命中时 2.5s 内回退英文
    items = await localizeNews(raw, "zh").catch(() => raw);
  } catch {
    items = [];
  }

  // 服务端与客户端共用同一个时间基准，避免相对时间在 hydration 时对不上
  // eslint-disable-next-line react-hooks/purity -- server component, per-request clock
  const now = Date.now();

  return (
    <PageShell wide>
      <PageHead
        title="头条新闻"
        sub={`中文意译 · 已加载 ${items.length} 条`}
        aside={
          <span
            className="inline-flex h-7 items-center rounded-full px-2 fs-14 font-semibold"
            style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
          >
            全球
          </span>
        }
      />
      <NewsFeed initial={items} now={now} lang="zh" />
    </PageShell>
  );
}
