import { RightRail } from "@/components/layout/b2/RightRail";
import { Suspense } from "react";
import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { fmCached } from "@/lib/entityData";
import { buildTeamSummaryContext } from "@/lib/summaryContext";
import { TabsBar } from "@/components/match/TabsBar";
import { TeamFixtures, SquadList } from "@/components/team/TeamPanels";
import { TeamStatsPanel } from "@/components/team/TeamStatsPanel";
import { TeamTransfersPanel } from "@/components/team/TeamTransfersPanel";
import { MiniTable, pickTableBlock } from "@/components/team/MiniTable";
import {
  CoachHistory,
  FixtureDifficulty,
  NewsSummary,
  TeamAbout,
} from "@/components/team/TeamInfoPanels";
import { TopRated, pickTopRated } from "@/components/team/TopRated";
import { PlayerAvatar } from "@/components/team/PlayerAvatar";
import { TeamHeader } from "@/components/team/b/TeamHeader";
import { Tile } from "@/components/team/b/Tile";
import { EmptyState } from "@/components/ui/States";
import { zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import { ingestTeamPayload } from "@/lib/ingest";
import { upsertTeamCoachHistory, type CoachHistoryRow } from "@/lib/coachDb";
import { flatFixtures } from "@/lib/format";
import { TrophyRoom } from "@/components/team/TrophyRoom";
import type { SquadMember, TeamFixtureItem, TeamPayloadData } from "@/components/team/types";
// 球队页 B 控制台皮肤（tmb- 前缀，只作用于本页；颜色全走 app/b-console.css 的 --b-* 令牌）
import "@/components/team/teamConsole.css";

/**
 * 球队页：ISR 120 秒（阵容/赛程/荣誉室是慢变数据，页面本身很重）。
 */
export const revalidate = 120;

/**
 * 让 Next 把这条动态路由当成 ISR：构建期不预生成任何参数（比赛/球队有几万个），
 * 首次访问时按需渲染并写进 Full Route Cache，之后 revalidate 秒内直接命中缓存。
 * 没有这个函数时，Next 16 会把带动态段的页面一律当作 Dynamic 渲染（每次请求都跑一遍
 * 服务端渲染 + DB 读取），500 并发下这是主要瓶颈。
 */
export async function generateStaticParams() {
  return [];
}

/** 上游对未知球队 id 返回 200 空对象（不是 404）：有 details.name 才算有效。 */
function isTeamPayload(d: TeamPayloadData | null | undefined): d is TeamPayloadData {
  return Boolean(d && d.details && typeof d.details.name === "string" && d.details.name.length > 0);
}

const TABS = [
  { key: "overview", labelKey: "overview" },
  { key: "fixtures", labelKey: "fixtures" },
  { key: "squad", labelKey: "squad" },
  { key: "stats", labelKey: "stats" },
  { key: "transfers", labelKey: "transfers" },
];

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; tab?: string[] }>;
}): Promise<Metadata> {
  const { id } = await params;
  let d: TeamPayloadData | null = null;
  try {
    d = await fmCached<TeamPayloadData>(`data/teams?id=${id}`, {
      revalidate: 600,
      // Round 38 热修：FotMob JSON API 401 时用球队页 HTML 的 __NEXT_DATA__ 兜底，
      // 否则 ISR 冷缓存渲染期抛错 → 500。payload 在 pageProps.fallback["team-{id}"]。
      pageFallback: {
        path: `/teams/${id}`,
        pick: (pp) =>
          (pp as { fallback?: Record<string, TeamPayloadData> } | null)?.fallback?.[
            `team-${id}`
          ] ?? null,
      },
    });
  } catch {
    d = null;
  }
  // Round 35：loading.tsx 会先流式输出骨架，页面再抛 notFound() 时状态码已定成
  // 200/500（软 404）。上游对未知球队返回 200 空对象，所以在这里先判存在性，
  // metadata 解析完之前 Next 不会 flush 首屏，此时 notFound() 才能返回真正 404。
  if (!isTeamPayload(d)) notFound();
  return {
    title: `${zhTeam(d.details.name)} — 赛程、阵容与数据 `,
    description: `${zhTeam(d.details.name)} 最新赛程、比赛结果、阵容与球员数据。`,
  };
}

export default async function TeamPage({
  params,
}: {
  params: Promise<{ id: string; tab?: string[] }>;
}) {
  const { id, tab } = await params;
  const active = tab?.[0] ?? "overview";

  let data: TeamPayloadData;
  try {
    data = await fmCached<TeamPayloadData>(`data/teams?id=${id}`, {
      revalidate: 600,
      // Round 38 热修：同 generateMetadata，API 401 时从球队页 __NEXT_DATA__ 兜底。
      pageFallback: {
        path: `/teams/${id}`,
        pick: (pp) =>
          (pp as { fallback?: Record<string, TeamPayloadData> } | null)?.fallback?.[
            `team-${id}`
          ] ?? null,
      },
    });
  } catch {
    notFound();
  }
  // 上游未知 id 返回 200 空对象：校验放这里，避免后续解构 details 抛 500
  if (!isTeamPayload(data)) notFound();

  try {
    ingestTeamPayload(data);
  } catch {
    /* 本地镜像失败不影响页面 */
  }

  const d = data.details;

  // 现任主帅：`overview.lastLineupStats.coach` 是上游唯一带 id 的现任教练字段。
  // 两处用途：①教练历史落本地库时补国籍；②overview「教练历史」同赛季排序时
  // 把现任主帅强制置顶（Round 35）。因此提升到 try 外，供渲染层直接使用。
  const currentCoachInfo = (
    data.overview as unknown as
      | {
          lastLineupStats?: {
            coach?: { id?: number; countryCode?: string; countryName?: string };
          };
        }
      | null
      | undefined
  )?.lastLineupStats?.coach;
  // 兜底：同一份 payload 的 squad.squad 里 `role.key === "coach"` 的成员也带 id
  // （上游偶尔不给 lastLineupStats，例如刚换帅/国际比赛日窗口）。
  const squadCoach = (data.squad?.squad ?? [])
    .flatMap((group) => group.members ?? [])
    .find((member) => member.role?.key === "coach");
  const currentCoachId =
    typeof currentCoachInfo?.id === "number"
      ? currentCoachInfo.id
      : typeof squadCoach?.id === "number"
        ? squadCoach.id
        : null;

  // 教练历史顺手落本地库，供 `/coach/[id]` 独立页离线读取（教练页本身不回源）。
  // 上游 coachHistory 没有国籍字段，只有当前教练（lastLineupStats.coach）带
  // countryCode / countryName：能对上 id 时才补，历史教练的国籍保持未知。
  try {
    const coachRows: CoachHistoryRow[] = (data.overview?.coachHistory ?? []).map((c) => {
      const ext = c as CoachHistoryRow;
      const isCurrent = currentCoachId !== null && currentCoachId === c.id;
      return {
        id: c.id ?? null,
        name: c.name ?? null,
        season: c.season ?? null,
        leagueId: typeof ext.leagueId === "number" ? ext.leagueId : null,
        leagueName: typeof ext.leagueName === "string" ? ext.leagueName : null,
        win: c.win ?? null,
        draw: c.draw ?? null,
        loss: c.loss ?? null,
        pointsPerGame: c.pointsPerGame ?? null,
        winPercentage: c.winPercentage ?? null,
        countryCode: isCurrent ? (currentCoachInfo?.countryCode ?? null) : null,
        country: isCurrent ? (currentCoachInfo?.countryName ?? null) : null,
      };
    });
    if (coachRows.length > 0) upsertTeamCoachHistory(d.id, coachRows);
  } catch {
    /* 本地镜像失败不影响页面 */
  }

  const fixtures = flatFixtures<TeamFixtureItem>(data.fixtures?.allFixtures);
  const groups = data.squad?.squad ?? [];
  const allMembers: SquadMember[] = groups.flatMap((g) => g.members ?? []);

  // 服务端组件：按请求取一次当前时间即可，不存在客户端重渲染的不稳定问题。
  // eslint-disable-next-line react-hooks/purity -- server component, per-request clock
  const now = Date.now();
  const upcoming = fixtures.filter(
    (f) => new Date(f.status?.utcTime ?? 0).getTime() >= now - 3600_000,
  );
  const past = fixtures
    .filter((f) => new Date(f.status?.utcTime ?? 0).getTime() < now - 3600_000)
    .reverse();

  const topScorers = allMembers
    .filter((m) => m.role?.key !== "coach" && (m.goals ?? 0) > 0)
    .sort((a, b) => (b.goals ?? 0) - (a.goals ?? 0) || (b.assists ?? 0) - (a.assists ?? 0))
    .slice(0, 6);
  const maxGoals = Math.max(1, ...topScorers.map((m) => m.goals ?? 0));

  const topRated = pickTopRated(data.overview?.topPlayers?.byRating?.players);

  const leagueId = data.stats?.primaryLeagueId ?? d.primaryLeagueId;
  const leagueName = d.primaryLeagueName ?? d.leagueName;

  // 有些 payload 里 table 存在但 all 为空（如国家队分组赛），别留一个空标题
  const miniTable = pickTableBlock(data.table, leagueId);
  const tableRow = miniTable.rows.find((r) => r.id === d.id) ?? null;
  const showMiniTable = miniTable.rows.some((r) => r.id === d.id);

  // 频道头 KPI：排名 / 积分取本队积分榜行，均分取全队（除教练组）个人评分均值。
  const squadRatings = allMembers
    .filter((m) => m.role?.key !== "coach" && typeof m.rating === "number" && m.rating > 0)
    .map((m) => m.rating as number);
  const ratingAvg = squadRatings.length
    ? squadRatings.reduce((sum, v) => sum + v, 0) / squadRatings.length
    : null;

  const tabs = TABS.map((t) => ({
    ...t,
    href: t.key === "overview" ? `/teams/${id}/overview` : `/teams/${id}/${t.key}`,
  }));

  return (
    <div className="fm-page md:mt-4 tmb b2-rail-page">
      <div className="tmb-shell overflow-clip">
        <TeamHeader
          id={d.id}
          name={d.name}
          country={d.country}
          leagueName={leagueName}
          venueName={data.overview?.venue?.widget?.name}
          rank={tableRow?.idx}
          points={tableRow?.pts}
          ratingAvg={ratingAvg}
          form={data.overview?.teamForm}
        />

        <TabsBar tabs={tabs} active={active} stickyTop={56} numbered />

        <div className="fm-fade">
          {active === "overview" && (
            <div
              data-reveal
              // 与已上线壳层一致：内联 opacity:1 兜底，脚本失败时内容不被渐显吃掉
              style={{ opacity: 1 } as CSSProperties}
              className="tmb-grid two"
            >
              <div className="tmb-col">
                {/* P9 每日摘要放最上面，像新闻摘要 */}
                <Suspense fallback={null}>
                  <NewsSummary
                    data={data.overview?.newsSummary}
                    context={buildTeamSummaryContext(data)}
                  />
                </Suspense>
                {upcoming.length > 0 && (
                  <TeamFixtures
                    fixtures={upcoming.slice(0, 6)}
                    teamId={d.id}
                    title="接下来的比赛"
                    src="NEXT"
                  />
                )}
                {/* P3 赛程难度紧跟「接下来的比赛」 */}
                <FixtureDifficulty data={data.overview?.fixtureDifficulty} />
                {past.length > 0 && (
                  <TeamFixtures
                    fixtures={past.slice(0, 5)}
                    teamId={d.id}
                    title="近期战绩"
                    src="RES"
                  />
                )}
                {showMiniTable ? (
                  <MiniTable table={data.table} teamId={d.id} primaryLeagueId={leagueId} />
                ) : null}
                {!upcoming.length && !past.length && <EmptyState compact title="暂无赛程" />}
              </div>

              <div className="tmb-col side">
                {topScorers.length > 0 && (
                  <Tile src="KEY" title="队内射手" meta="进球">
                    <ol className="tmb-rank">
                      {topScorers.map((m, i) => (
                        <li key={m.id}>
                          <span className="p">{String(i + 1).padStart(2, "0")}</span>
                          <PlayerAvatar id={m.id} name={m.name} size={20} />
                          <span className="nm">
                            <Link href={`/players/${m.id}`}>{zhPlayer(m.name)}</Link>
                            <small>{m.assists ?? 0} 助攻</small>
                          </span>
                          <span className="tmb-lv" aria-hidden>
                            <i
                              className={i === 0 ? "lead" : ""}
                              style={
                                {
                                  "--w": `${Math.round(((m.goals ?? 0) / maxGoals) * 100)}%`,
                                } as CSSProperties
                              }
                            />
                          </span>
                          <span className="v">{m.goals ?? 0}</span>
                        </li>
                      ))}
                    </ol>
                  </Tile>
                )}
                {topRated.length > 0 && <TopRated players={topRated} />}
                {/* P4 教练历史 / P5 球队简介：信息类 */}
                <CoachHistory
                  history={data.overview?.coachHistory}
                  currentCoachId={currentCoachId}
                />
                <TrophyRoom trophies={data.history?.trophyList} />
                <TeamAbout venue={data.overview?.venue} country={d.country} />
              </div>
            </div>
          )}

          {active === "fixtures" && (
            <div className="tmb-grid">
              <div className="tmb-col">
                <TeamFixtures
                  fixtures={fixtures}
                  teamId={d.id}
                  folding
                  title="全部赛程"
                  src="FIX"
                />
              </div>
            </div>
          )}
          {active === "squad" && (
            <div className="tmb-grid">
              <div className="tmb-col">
                <SquadList groups={groups} />
              </div>
            </div>
          )}
          {active === "stats" && (
            <div className="tmb-grid">
              <div className="tmb-col">
                <TeamStatsPanel
                  stats={data.stats}
                  members={allMembers}
                  leagueName={leagueName}
                />
              </div>
            </div>
          )}
          {active === "transfers" && (
            <div className="tmb-grid">
              <div className="tmb-col">
                <TeamTransfersPanel data={data.transfers?.data} />
              </div>
            </div>
          )}
        </div>
      </div>      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "全部联赛", href: "/all-leagues" },
          { label: "转会与传闻", href: "/transfers" },
          { label: "FIFA 排名", href: "/fifaranking" },
          { label: "世界新闻", href: "/news" },
        ]}
        more={[{ href: "/", label: "今日赛程" }]}
      />

    </div>
  );
}
