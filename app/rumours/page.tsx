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
    <PageShell>
      <PageHead
        title="转会传闻"
        sub={
          failed
            ? "上游暂时不可用"
            : rows.length === 0
              ? "今日暂无汇总"
              : `今日汇总 · ${rows.length} 条${hits > rows.length ? `（共 ${hits} 条）` : ""}`
        }
        aside={
          <span
            className="inline-flex h-7 items-center rounded-full px-2 fs-14 font-semibold"
            style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
          >
            流言
          </span>
        }
      />
      <RumourList rows={rows} />
    </PageShell>
  );
}
