import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { fm, teamLogo } from "@/lib/fotmob";
import { fmCached } from "@/lib/entityData";
import { buildTeamSummaryContext } from "@/lib/summaryContext";
import { TabsBar } from "@/components/match/TabsBar";
import { TeamFixtures, SquadList, FormPills } from "@/components/team/TeamPanels";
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
import { FavStar } from "@/components/ui/FavStar";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { zhPlayer } from "@/lib/zhPlayers";
import { ingestTeamPayload } from "@/lib/ingest";
import { upsertTeamCoachHistory, type CoachHistoryRow } from "@/lib/coachDb";
import { flatFixtures } from "@/lib/format";
import { TrophyRoom } from "@/components/team/TrophyRoom";
import type { SquadMember, TeamFixtureItem, TeamPayloadData } from "@/components/team/types";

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

  const topRated = pickTopRated(data.overview?.topPlayers?.byRating?.players);

  const leagueId = data.stats?.primaryLeagueId ?? d.primaryLeagueId;
  const leagueName = d.primaryLeagueName ?? d.leagueName;

  // 有些 payload 里 table 存在但 all 为空（如国家队分组赛），别留一个空标题
  const showMiniTable = pickTableBlock(data.table, leagueId).rows.some((r) => r.id === d.id);

  const tabs = TABS.map((t) => ({
    ...t,
    href: t.key === "overview" ? `/teams/${id}/overview` : `/teams/${id}/${t.key}`,
  }));

  return (
    <div className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5">
      <div
        className="fm-glass overflow-clip md:rounded-[10px]"
      >
        <div className="flex items-center gap-3 px-4 py-3.5">
          <img
            src={teamLogo(d.id, "big")}
            alt=""
            width={48}
            height={48}
            className="h-12 w-12 object-contain"
          />
          <div className="min-w-0 flex-1">
            <h1 className="truncate fs-16 font-semibold leading-tight">{zhTeam(d.name)}</h1>
            <p className="mt-0.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
              {d.country ? zhCountryOrCode(d.country) : ""}
              {leagueName ? ` · ${zhLeague(leagueName)}` : ""}
            </p>
          </div>
          {data.overview?.teamForm?.length ? (
            <FormPills form={data.overview.teamForm} />
          ) : null}
          <FavStar kind="team" id={d.id} name={d.name} size={19} />
        </div>

        <TabsBar tabs={tabs} active={active} stickyTop={56} />

        <div className="fm-fade">
          {active === "overview" && (
            <div data-reveal className="pb-2 lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(360px,26%,430px)] lg:items-start lg:gap-4 lg:px-3">
              <div className="min-w-0 lg:col-start-1 lg:row-start-1">
                {/* P9 每日摘要放最上面，像新闻摘要 */}
                <Suspense fallback={null}>
                  <NewsSummary
                    data={data.overview?.newsSummary}
                    context={buildTeamSummaryContext(data)}
                  />
                </Suspense>
                {upcoming.length > 0 && (
                  <>
                    <Head>接下来的比赛</Head>
                    <TeamFixtures fixtures={upcoming.slice(0, 6)} teamId={d.id} />
                  </>
                )}
                {/* P3 赛程难度紧跟「接下来的比赛」 */}
                <FixtureDifficulty data={data.overview?.fixtureDifficulty} />
                {past.length > 0 && (
                  <>
                    <Head>近期战绩</Head>
                    <TeamFixtures fixtures={past.slice(0, 5)} teamId={d.id} />
                  </>
                )}
                {showMiniTable ? (
                  <>
                    <Head>积分榜</Head>
                    <MiniTable
                      table={data.table}
                      teamId={d.id}
                      primaryLeagueId={leagueId}
                    />
                  </>
                ) : null}
                {!upcoming.length && !past.length && (
                  <p
                    className="px-4 py-12 text-center fs-14"
                    style={{ color: "var(--fm-ink-4)" }}
                  >
                    暂无赛程
                  </p>
                )}
              </div>

              <div className="min-w-0 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-[110px]">
                {topScorers.length > 0 && (
                  <>
                    <Head>队内射手</Head>
                    <div className="pb-1 pt-0.5">
                      <div
                        className="overflow-hidden rounded-[8px] border"
                        style={{ borderColor: "var(--fm-line)" }}
                      >
                        {topScorers.map((m) => (
                          <Link
                            key={m.id}
                            href={`/players/${m.id}`}
                            className="hv-line flex h-[32px] items-center border-b px-2.5 last:border-0"
                            style={{ borderColor: "var(--fm-line-soft)" }}
                          >
                            <span data-zoom-inner className="flex h-full min-w-0 flex-1 items-center gap-2">
                            <PlayerAvatar id={m.id} name={m.name} size={20} />
                            <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                              {zhPlayer(m.name)}
                            </span>
                            <span
                              className="w-[46px] shrink-0 text-right fs-14 tabular-nums"
                              style={{ color: "var(--fm-ink-4)" }}
                            >
                              {m.assists ?? 0} 助攻
                            </span>
                            <span className="w-[42px] shrink-0 text-right fs-14 font-semibold tabular-nums">
                              {m.goals ?? 0} 球
                            </span>
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  </>
                )}
                {topRated.length > 0 && (
                  <>
                    <Head>评分最高</Head>
                    <TopRated players={topRated} />
                  </>
                )}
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
            <TeamFixtures fixtures={fixtures} teamId={d.id} folding />
          )}
          {active === "squad" && <SquadList groups={groups} />}
          {active === "stats" && (
            <TeamStatsPanel
              stats={data.stats}
              members={allMembers}
              leagueName={leagueName}
            />
          )}
          {active === "transfers" && <TeamTransfersPanel data={data.transfers?.data} />}
        </div>
      </div>
    </div>
  );
}

function Head({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="mt-1 border-b px-4 pb-1.5 pt-3 fs-14 font-semibold uppercase"
      style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-3)" }}
    >
      {children}
    </div>
  );
}
