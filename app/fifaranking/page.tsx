import type { Metadata } from "next";
import Link from "next/link";
import { fm, teamLogo } from "@/lib/fotmob";
import { zhCountry } from "@/lib/zhCountries";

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
    <div className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5">
      <div
        className="fm-glass md:rounded-[10px]"
      >
        <div className="flex items-end justify-between px-4 pb-2 pt-3.5">
          <div>
            <h1 className="fs-16 font-semibold">FIFA 世界排名 — {genderZh}</h1>
            <p className="mt-0.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
              {genderZh} · 更新于 {periodId.slice(0, 4)}-{periodId.slice(4, 6)}-{periodId.slice(6, 8)}
            </p>
          </div>
          {/* 男女切换走真实请求（URL 参数），不是前端过滤 */}
          <div className="flex items-center gap-2">
            <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
              共 {rows.length} 队
            </span>
            <div
              role="group"
              aria-label="选择性别"
              className="flex shrink-0 items-center rounded-[7px] p-0.5"
              style={{ background: "var(--fm-hover)" }}
            >
            {([
              { key: "men", label: "男足" },
              { key: "women", label: "女足" },
            ] as const).map((g) => {
              const on = gender === g.key;
              return (
                <Link
                  key={g.key}
                  href={`/fifaranking?gender=${g.key}`}
                  data-p8={g.key === "men" ? "gender-men" : "gender-women"}
                  aria-current={on ? "page" : undefined}
                  className="rounded-[5px] px-2.5 py-1 fs-14 font-semibold transition-colors"
                  style={{
                    background: on ? "var(--fm-card)" : "var(--fm-hover)",
                    color: on ? "var(--fm-ink)" : "var(--fm-ink-3)",
                    border: `1px solid ${on ? "var(--fm-line)" : "transparent"}`,
                  }}
                >
                  {g.label}
                </Link>
              );
            })}
            </div>
          </div>
        </div>

        <div
          className="flex items-center gap-2 border-b px-4 py-1.5 fs-14 font-semibold uppercase"
          style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-4)" }}
        >
          <span className="w-7 text-center">#</span>
          <span className="flex-1">球队</span>
          <span className="w-14 text-center">积分</span>
          <span className="w-12 text-right">变化</span>
        </div>

        {rows.length === 0 ? (
          <p className="px-4 py-16 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
            暂无排名数据
          </p>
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
                  className="hv-line flex items-center gap-2 border-b px-4 py-[7px] last:border-0"
                  style={{ borderColor: "var(--fm-line-soft)" }}
                >
                  <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      className="w-7 text-center fs-14 font-semibold tabular-nums"
                      style={{
                        color:
                          r.rank === 1
                            ? "var(--gold)"
                            : r.rank <= 3
                              ? "var(--color-brand)"
                              : "var(--fm-ink-3)",
                      }}
                    >
                      {r.rank}
                    </span>
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <img
                        src={teamLogo(r.id)}
                        alt=""
                        width={18}
                        height={18}
                        loading="lazy"
                        className="h-[18px] w-[18px] object-contain"
                      />
                      <span className="truncate fs-14 font-semibold">{zhCountry(r.name)}</span>
                    </span>
                    <span className="w-14 text-center fs-14 font-semibold tabular-nums">
                      {r.totalPoints?.toFixed?.(2).replace(/\.00$/, "") ?? r.totalPoints}
                    </span>
                    <span
                      className="w-12 text-right fs-14 font-semibold tabular-nums"
                      style={{
                        color:
                          diff > 0
                            ? "var(--color-brand)"
                            : diff < 0
                              ? "var(--color-live)"
                              : "var(--fm-ink-4)",
                      }}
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
