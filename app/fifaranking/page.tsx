import type { Metadata } from "next";
import Link from "next/link";
import { fm, teamLogo } from "@/lib/fotmob";
import { zhCountry } from "@/lib/zhCountries";
import { EmptyState } from "@/components/ui/States";

interface RankRow {
  name: string;
  id: number;
  rank: number;
  totalPoints: number;
  previousPoints?: number;
  pointsDiff?: number;
  gainedRank?: boolean;
  lostRank?: boolean;
}

export const metadata: Metadata = {
  title: "FIFA 世界排名 — 男足",
  description: "FIFA 男子国家队世界排名，含积分变化与排名升降。",
};

export default async function FifaRankingPage({
  searchParams,
}: {
  searchParams: Promise<{ gender?: string }>;
}) {
  const sp = await searchParams;
  const gender: "men" | "women" = sp?.gender === "women" ? "women" : "men";
  const genderZh = gender === "women" ? "女足" : "男足";

  let periodId = gender === "women" ? "20261020" : "20261007";
  let rows: RankRow[] = [];

  try {
    const periods = await fm<
      { id?: number; periodId?: string | number; name?: string; date?: string }[]
    >(`data/fifarankings/period?gender=${gender}`, { revalidate: 3600 });
    const first = Array.isArray(periods) ? periods[0] : null;
    const pid =
      (first as { periodId?: string | number; id?: string | number } | null)?.periodId ??
      (first as { id?: string | number } | null)?.id;
    if (pid) periodId = String(pid);
  } catch {
    /* keep default period */
  }

  try {
    rows = await fm<RankRow[]>(
      `data/fifarankings/ranking?gender=${gender}&periodId=${periodId}`,
      { revalidate: 3600 },
    );
  } catch {
    rows = [];
  }

  return (
    <div className="fm-page md:mt-4">
      <div className="fm-glass">
        <div className="flex items-end justify-between px-4 pb-2 pt-3">
          <div>
            <h1 className="fs-16 font-semibold">FIFA 世界排名 — {genderZh}</h1>
            <p className="mt-1 fs-14 text-ink-4">
              {genderZh} · 更新于 {periodId.slice(0, 4)}-{periodId.slice(4, 6)}-{periodId.slice(6, 8)}
            </p>
          </div>
          {/* 男女切换走真实请求（URL 参数），不是前端过滤 */}
          <div className="flex items-center gap-2">
            <span className="fs-14 text-ink-4">共 {rows.length} 队</span>
            <div
              role="group"
              aria-label="选择性别"
              className="flex shrink-0 items-center rounded-md bg-hover p-1"
            >
            {([
              { key: "men", label: "男足" },
              { key: "women", label: "女足" },
            ] as const).map((g) => {
              const on = gender === g.key;
              return (
                /* 分段按钮视觉 28 高，fm-hit 把命中区补到 44（落在页头留白里） */
                <Link
                  key={g.key}
                  href={`/fifaranking?gender=${g.key}`}
                  data-p8={g.key === "men" ? "gender-men" : "gender-women"}
                  aria-current={on ? "page" : undefined}
                  className={`fm-hit rounded-sm border px-3 py-1 fs-14 font-semibold transition-colors ${
                    on ? "border-line bg-card text-ink" : "border-transparent bg-hover text-ink-3"
                  }`}
                >
                  {g.label}
                </Link>
              );
            })}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 border-b border-line px-4 py-2 fs-14 font-semibold uppercase text-ink-4">
          <span className="w-7 text-center">#</span>
          <span className="flex-1">球队</span>
          <span className="w-14 text-center">积分</span>
          <span className="w-12 text-right">变化</span>
        </div>

        {rows.length === 0 ? (
          <EmptyState title="暂无排名数据" />
        ) : (
          <div className="fm-fade">
            {rows.map((r) => {
              const diff = r.pointsDiff ?? 0;
              return (
                /* 悬停复用全站 .hv-line：外层行只做底色 + 6% 冷色阴影，内容包
                   data-zoom-inner 由 CSS 放大 1.5%，避免整行放大被卡片 overflow 裁切。
                   这里行不是 <table>，外层 fm-glass 卡片没有 overflow-hidden，无需额外裁切处理。 */
                <Link
                  key={r.id}
                  href={`/teams/${r.id}/overview`}
                  className="group hv-line fm-focus-inset flex min-h-row-dense items-center gap-2 border-b border-line-soft px-4 last:border-0"
                >
                  <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
                    {/* 第 1 名金色文字走 gold-ink（--gold 只做填充），2–3 名蓝色文字走 brand-text */}
                    <span
                      className={`w-7 text-center fs-14 font-semibold tabular-nums ${
                        r.rank === 1
                          ? "text-gold-ink"
                          : r.rank <= 3
                            ? "text-brand-text"
                            : "text-ink-3"
                      }`}
                    >
                      {r.rank}
                    </span>
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <img
                        src={teamLogo(r.id)}
                        alt=""
                        width={20}
                        height={20}
                        loading="lazy"
                        className="size-5 object-contain"
                      />
                      <span className="truncate fs-14 font-semibold">{zhCountry(r.name)}</span>
                    </span>
                    <span className="w-14 text-center fs-14 font-semibold tabular-nums">
                      {r.totalPoints?.toFixed?.(2).replace(/\.00$/, "") ?? r.totalPoints}
                    </span>
                    <span
                      className={`w-12 text-right fs-14 font-semibold tabular-nums ${
                        diff > 0
                          ? "text-brand-text"
                          : diff < 0
                            ? "text-live"
                            : "text-ink-4 group-hover:text-ink-3"
                      }`}
                    >
                      {diff > 0 ? `+${diff}` : diff === 0 ? "—" : diff}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
