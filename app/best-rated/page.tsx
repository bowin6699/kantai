import { RightRail } from "@/components/layout/b2/RightRail";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { fm, scrapeNextData, teamLogo, playerImage, UA } from "@/lib/fotmob";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhTeam } from "@/lib/zhNames";
import { Avatar } from "@/components/extra/Avatar";
import { Code, Notice, PageHead, PageShell, SectionLabel } from "@/components/extra/Shell";
import { ratingBg } from "@/components/team/rating";
import { EmptyState } from "@/components/ui/States";

export const metadata: Metadata = {
  title: "最佳球员 — 赛季场均评分榜",
  description: "按赛季场均评分排名的球员榜，随附射手榜、评分榜与联赛数据入口。",
};

interface RatingEntry {
  ParticipantName?: string;
  ParticiantId?: number;
  ParticipantId?: number;
  TeamId?: number;
  TeamName?: string;
  StatValue?: number;
  MatchesPlayed?: number;
  MinutesPlayed?: number;
  Rank?: number;
}

interface RatingPayload {
  LeagueName?: string;
  TopLists?: { StatName?: string; StatList?: RatingEntry[] }[];
}

interface BestRatedPageProps {
  leagues?: {
    maleLeagues?: { id: number; name: string; ccode?: string }[];
  };
}

const LEAGUE_ID = 47;

/** 上游 best-rated 页面的 __NEXT_DATA__ 只给联赛列表，评分榜单在 data.fotmob.com 的静态榜里 */
async function loadRatingBoard(): Promise<{
  rows: RatingEntry[];
  seasonName: string;
  leagueName: string;
}> {
  const seasonPayload = await fm<{ seasons?: { id: number; name: string }[] }>(
    `data/leagueseasondeepstats?id=${LEAGUE_ID}`,
    { revalidate: 3600 },
  );
  const season = seasonPayload?.seasons?.[0];
  if (!season?.id) return { rows: [], seasonName: "", leagueName: "" };

  const res = await fetch(
    `https://data.fotmob.com/stats/${LEAGUE_ID}/season/${season.id}/rating.json`,
    {
      headers: { "User-Agent": UA, Accept: "application/json" },
      next: { revalidate: 3600 },
    },
  );
  if (!res.ok) return { rows: [], seasonName: season.name, leagueName: "" };

  const payload = (await res.json()) as RatingPayload;
  const list =
    payload?.TopLists?.find((b) => b.StatName === "rating") ?? payload?.TopLists?.[0];
  const rows = (list?.StatList ?? [])
    .filter((r) => (r.ParticipantName ?? "").trim().length > 0)
    .slice(0, 30);

  return {
    rows,
    seasonName: season.name,
    leagueName: payload?.LeagueName ?? "Premier League",
  };
}

function ratingText(v?: number): string {
  if (typeof v !== "number" || Number.isNaN(v)) return "—";
  return v.toFixed(2);
}

function EntryCards() {
  const cards = [
    {
      title: "射手榜",
      desc: "英超本赛季进球排行",
      href: `/leagues/${LEAGUE_ID}/stats`,
    },
    {
      title: "评分榜",
      desc: "完整赛季评分与球员数据",
      href: `/leagues/${LEAGUE_ID}/stats`,
    },
    {
      title: "联赛数据",
      desc: "浏览全部 500+ 项赛事",
      href: "/all-leagues",
    },
  ];

  return (
    <div className="grid gap-2 px-3 py-3 sm:grid-cols-3">
      {cards.map((c) => (
        <Link
          key={c.title}
          href={c.href}
          className="group block rounded-md border border-line px-3 py-3 transition-colors hover:bg-hover hv"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="fs-14 font-semibold">{c.title}</span>
            <ChevronRight
              aria-hidden
              className="size-4 shrink-0 text-ink-4 group-hover:text-ink-3"
              strokeWidth={2.25}
            />
          </div>
          <p className="fs-14 text-ink-4 group-hover:text-ink-3">{c.desc}</p>
        </Link>
      ))}
    </div>
  );
}

export default async function BestRatedPage() {
  let upstreamLeagues = 0;
  try {
    const page = await scrapeNextData<BestRatedPageProps>("/best-rated");
    upstreamLeagues = page?.leagues?.maleLeagues?.length ?? 0;
  } catch {
    upstreamLeagues = 0;
  }

  let rows: RatingEntry[] = [];
  let seasonName = "";
  let leagueName = "";
  try {
    const board = await loadRatingBoard();
    rows = board.rows;
    seasonName = board.seasonName;
    leagueName = board.leagueName;
  } catch {
    rows = [];
  }

  const leagueLabel = !leagueName || leagueName === "Premier League" ? "英超" : leagueName;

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
        kicker="CH 01 · 最佳评分"
        title="最佳球员"
        sub={
          rows.length
            ? `${leagueLabel} ${seasonName} · 场均评分`
            : "上游未提供综合评分榜"
        }
        aside={
          <span className="rounded-full bg-hover px-2 py-1 fs-14 font-semibold tabular-nums text-ink-3">
            {rows.length ? `前 ${rows.length}` : "降级"}
          </span>
        }
      />

      <Notice title="关于这个榜单">
        FotMob 的「全站最佳球员」榜单依赖其内部接口按需生成，该接口已下线，
        榜单页本身只下发联赛列表
        {upstreamLeagues ? `（${upstreamLeagues} 项男足赛事）` : ""}。因此这里展示的是可稳定获取的
        <b className="text-ink-2">英超当前赛季真实评分榜</b>
        ，完整榜单请走下方入口。
      </Notice>

      {rows.length > 0 ? (
        <>
          <SectionLabel>评分榜 · 前 {rows.length} 名</SectionLabel>
          <div className="fm-fade">
            {rows.map((r, i) => {
              const id = r.ParticiantId ?? r.ParticipantId ?? 0;
              const name = r.ParticipantName ? zhPlayer(r.ParticipantName) : "未知球员";
              const rank = r.Rank ?? i + 1;
              return (
                <Link
                  key={`${id}-${i}`}
                  href={id ? `/players/${id}` : `/leagues/${LEAGUE_ID}/stats`}
                  className="group fm-focus-inset flex min-h-row items-center gap-3 border-b border-line-soft px-4 py-2 transition-colors last:border-0 hover:bg-hover hv"
                >
                  <span
                    className={`w-5 shrink-0 text-center fs-14 font-semibold tabular-nums ${
                      rank === 1
                        ? "text-gold-ink"
                        : rank === 2
                          ? "text-[var(--fm-red-text)]"
                          : rank === 3
                            ? "text-brand-text"
                            : "text-ink-4 group-hover:text-ink-3"
                    }`}
                  >
                    {rank}
                  </span>
                  <Avatar src={id ? playerImage(id) : null} name={name} size={26} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate fs-14 font-semibold">{name}</div>
                    <div className="flex items-center gap-1 fs-14 text-ink-4 group-hover:text-ink-3">
                      {r.TeamId ? (
                        <Avatar
                          src={teamLogo(r.TeamId)}
                          name={r.TeamName ? zhTeam(r.TeamName) : "?"}
                          size={11}
                          shape="square"
                        />
                      ) : null}
                      <span className="truncate">{r.TeamName ? zhTeam(r.TeamName) : "—"}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end">
                    <div
                      className="grid h-6 min-w-10 place-items-center rounded-sm px-1 fs-14 font-semibold tabular-nums"
                      style={{
                        background:
                          typeof r.StatValue === "number" && r.StatValue > 0
                            ? ratingBg(r.StatValue)
                            : "var(--fm-rate-none)",
                        color: "var(--fm-rate-ink)",
                      }}
                    >
                      {ratingText(r.StatValue)}
                    </div>
                    <div className="fs-14 tabular-nums text-ink-4 group-hover:text-ink-3">
                      {r.MatchesPlayed ? `${r.MatchesPlayed} 场` : "—"}
                      {r.MinutesPlayed ? ` · ${r.MinutesPlayed}′` : ""}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      ) : (
        <EmptyState
          title="上游未提供最佳球员数据"
          hint="评分榜接口与页面数据均无法获取，本页不做推测展示。可以从下面的联赛数据入口查看球员统计。"
        />
      )}

      <SectionLabel>替代入口</SectionLabel>
      <EntryCards />
    </PageShell>
  );
}
