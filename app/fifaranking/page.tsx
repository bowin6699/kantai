import { RightRail } from "@/components/layout/b2/RightRail";
import type { Metadata } from "next";
import Link from "next/link";
import { fm, teamLogo } from "@/lib/fotmob";
import { zhCountry } from "@/lib/zhCountries";
import { EmptyState } from "@/components/ui/States";
import "./b-fifa.css";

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

  /** 榜单元信息全部来自真实数据：更新日期取 periodId，榜首取第 1 行。 */
  const updated = `${periodId.slice(0, 4)}-${periodId.slice(4, 6)}-${periodId.slice(6, 8)}`;
  const leader = rows[0];
  const topGain = rows.reduce((n, r) => Math.max(n, r.pointsDiff ?? 0), 0);

  return (
    <div className="fm-page md:mt-4 b2-page b2-fifa b2-rail-page">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 05</b>
            <i aria-hidden="true">·</i>
            <span>FIFA 排名</span>
            <i className="b2-fifa-hide-sm" aria-hidden="true">
              ·
            </i>
            <span className="b2-fifa-hide-sm">WORLD RANKING</span>
          </p>
          <h1>FIFA 世界排名 — {genderZh}</h1>
          <p className="b2-ph-sub">
            FIFA 官方积分榜 · 更新于 {updated} · 「变化」列为对比上一期的积分差
          </p>
        </div>

        {rows.length > 0 ? (
          <div className="b2-ph-kpis">
            <div className="b2-ph-kpi">
              <small>收录</small>
              <strong>
                {rows.length}
                <em>队</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>更新</small>
              <strong className="b2-fifa-kpi-date">{updated}</strong>
            </div>
            <div className="b2-ph-kpi">
              <small>榜首</small>
              <strong>{leader ? zhCountry(leader.name) : "—"}</strong>
            </div>
            <div className="b2-ph-kpi">
              <small>最大涨幅</small>
              <strong>
                {topGain > 0 ? `+${topGain}` : "—"}
                {topGain > 0 ? <em>分</em> : null}
              </strong>
            </div>
          </div>
        ) : null}
      </header>

      <section className="b2-fifa-panel" aria-labelledby="fifa-board-heading">
        <div className="b2-fifa-th">
          <span className="src">RANK</span>
          <h2 id="fifa-board-heading">积分榜 · {genderZh}</h2>
          <span className="meta">{rows.length} 队</span>
        </div>

        {/* 男女切换走真实请求（URL 参数），不是前端过滤 */}
        <div className="b2-fifa-bar">
          <div role="group" aria-label="选择性别" className="b2-fifa-seg">
            {([
              { key: "men", label: "男足" },
              { key: "women", label: "女足" },
            ] as const).map((g) => {
              const on = gender === g.key;
              return (
                /* 分段按钮视觉 28 高，fm-hit 把命中区补到 44（落在工具条留白里） */
                <Link
                  key={g.key}
                  href={`/fifaranking?gender=${g.key}`}
                  data-p8={g.key === "men" ? "gender-men" : "gender-women"}
                  aria-current={on ? "page" : undefined}
                  className="fm-hit"
                >
                  {g.label}
                </Link>
              );
            })}
          </div>
          <span className="b2-fifa-note">
            {gender === "women" ? "WOMEN" : "MEN"} · FIFA POINTS
          </span>
        </div>

        {rows.length === 0 ? (
          <EmptyState title="暂无排名数据" />
        ) : (
          <>
            <div className="b2-fifa-colhead" aria-hidden="true">
              <span>#</span>
              <span>球队</span>
              <span className="num">积分</span>
              <span className="num">变化</span>
            </div>
            {rows.map((r) => {
              const diff = r.pointsDiff ?? 0;
              return (
                <Link
                  key={r.id}
                  href={`/teams/${r.id}/overview`}
                  data-top={r.rank <= 3 ? r.rank : undefined}
                  className="b2-fifa-row fm-focus-inset"
                >
                  <span className="b2-fifa-rank">{r.rank}</span>
                  <span className="b2-fifa-team">
                    <img src={teamLogo(r.id)} alt="" width={20} height={20} loading="lazy" />
                    <span className="b2-fifa-name">{zhCountry(r.name)}</span>
                  </span>
                  <span className="b2-fifa-pts">
                    {r.totalPoints?.toFixed?.(2).replace(/\.00$/, "") ?? r.totalPoints}
                  </span>
                  <span className="b2-fifa-diff" data-dir={diff > 0 ? "up" : diff < 0 ? "down" : undefined}>
                    {diff > 0 ? `+${diff}` : diff === 0 ? "—" : diff}
                  </span>
                </Link>
              );
            })}
          </>
        )}
      </section>      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "今日赛程", href: "/" },
          { label: "全部联赛", href: "/all-leagues" },
          { label: "FIFA 排名", href: "/fifaranking" },
          { label: "世界新闻", href: "/news" },
        ]}
      />

    </div>
  );
}
