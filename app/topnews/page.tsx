import { RightRail } from "@/components/layout/b2/RightRail";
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
    <PageShell wide rail={
      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "世界新闻", href: "/news" },
          { label: "转会与传闻", href: "/transfers" },
          { label: "全部联赛", href: "/all-leagues" },
          { label: "FIFA 排名", href: "/fifaranking" },
        ]}
      />
    }>
      <PageHead
        kicker="CH 02 · 头条"
        title="头条新闻"
        sub={`中文意译 · 已加载 ${items.length} 条`}
        aside={
          <span className="b2-chip">
            全球
          </span>
        }
      />
      <NewsFeed initial={items} now={now} lang="zh" />
    </PageShell>
  );
}
