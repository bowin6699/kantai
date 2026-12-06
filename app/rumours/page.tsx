import { RightRail } from "@/components/layout/b2/RightRail";
import type { Metadata } from "next";
import { fm } from "@/lib/fotmob";
import { PageHead, PageShell } from "@/components/extra/Shell";
import { RumourList, type RumourRow } from "@/components/extra/RumourList";

export const metadata: Metadata = {
  title: "转会传闻 — 实时流言与转会动态",
  description: "足球转会传闻聚合：球员、原东家、潜在下家、转会费与传闻日期。",
};

interface RumoursPayload {
  transfers?: RumourRow[];
  hits?: number;
}

export default async function RumoursPage() {
  let rows: RumourRow[] = [];
  let hits = 0;
  let failed = false;

  try {
    const data = await fm<RumoursPayload>("data/rumours", { revalidate: 300 });
    rows = Array.isArray(data?.transfers) ? data.transfers : [];
    hits = typeof data?.hits === "number" ? data.hits : rows.length;
  } catch {
    failed = true;
    rows = [];
  }

  return (
    <PageShell rail={
      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "世界新闻", href: "/news" },
          { label: "转会与传闻", href: "/transfers" },
          { label: "今日赛程", href: "/" },
          { label: "全部联赛", href: "/all-leagues" },
        ]}
      />
    }>
      <PageHead
        kicker="CH 02 · 转会传闻"
        title="转会传闻"
        sub={
          failed
            ? "上游暂时不可用"
            : rows.length === 0
              ? "今日暂无汇总"
              : `今日汇总 · ${rows.length} 条${hits > rows.length ? `（共 ${hits} 条）` : ""}`
        }
        aside={
          <span className="b2-chip">
            流言
          </span>
        }
      />
      <RumourList rows={rows} />
    </PageShell>
  );
}
