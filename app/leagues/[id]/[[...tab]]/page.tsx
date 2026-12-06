import { RightRail } from "@/components/layout/b2/RightRail";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ingestLeaguePayload } from "@/lib/ingest";
import { shouldIngest } from "@/lib/ingestThrottle";
import { writeSeasonIndexMirror } from "@/lib/leagueMirror";
import { fm } from "@/lib/fotmob";
import { fmCached } from "@/lib/entityData";
import type { LeaderBoard, LeaderParticipant, LeagueLegend, LeaguePayload, LeagueTableRow } from "@/lib/leagueTypes";
import { TabsBar } from "@/components/match/TabsBar";
import { LeagueTable } from "@/components/league/LeagueTable";
import { FixturesList, LeaderBoards } from "@/components/league/LeaguePanels";
import { LeagueStatsPanel } from "@/components/league/LeagueStatsPanel";
import { TransfersPanel } from "@/components/league/TransfersPanel";
import type { LeagueTransfer } from "@/components/league/TransfersPanel";
import { BracketPanel } from "@/components/league/BracketPanel";
import { LeagueSeasonPicker, SeasonPillStatic } from "@/components/league/LeagueSeasonPicker";
import { FavStar } from "@/components/ui/FavStar";
import { LeagueLogo } from "@/components/ui/LeagueLogo";
import { EmptyState } from "@/components/ui/States";
import { zhLeague } from "@/lib/zhNames";
import { zhCcode } from "@/lib/zhCountries";
import {
  getLeague,
  getLeagueLeaders,
  getLeagueSeason,
  getLeagueSeasonIndex,
  listLeagueLeaderSeasons,
  listLeagueSeasons,
} from "@/lib/db";

/**
 * 联赛页：ISR 60 秒（积分榜/赛程/球员榜都来自 300 秒缓存的上游 payload，
 * 整页再缓存一层，避免每次刷新都重新渲染 20 行积分榜 + 五条榜单）。
 */
export const revalidate = 60;

/** transfers 线上结构和 lib/leagueTypes 里的旧声明不同，这里覆盖掉 */
type Payload = Omit<LeaguePayload, "transfers"> & {
  transfers?: { data?: LeagueTransfer[] | null } | null;
  /** true = 上游该赛季不可用，页面内容来自本地已回填的历史赛季（只有积分榜） */
  localMirror?: boolean;
};

const TABS = [
  { key: "overview", labelKey: "overview" },
  { key: "fixtures", labelKey: "fixtures" },
  { key: "table", labelKey: "table" },
  { key: "stats", labelKey: "stats" },
  { key: "transfers", labelKey: "transfers" },
];

/** 只有杯赛（playoff 非空）才追加「对阵图」tab，联赛保持原样 */
const BRACKET_TAB = { key: "bracket", labelKey: "bracket" };

type SearchParams = Record<string, string | string[] | undefined>;

function readSeason(sp?: SearchParams): string | undefined {
  if (!sp) return undefined;
  const raw = sp.season;
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v && v.trim() ? v.trim() : undefined;
}

/**
 * 本地榜单镜像 → LeaderBoards 认识的 board 形状。只挑行 id>0 的榜（球员榜）；
 * 球队榜（`_team` 结尾、行 id 为 0）跳过——LeaguePanels 是按球员卡片渲染的。
 */
function mirroredBoards(lid: number, season: string | undefined): LeaderBoard[] {
  if (!season) return [];
  const mirror = getLeagueLeaders(lid, season);
  if (!mirror) return [];
  const boards: LeaderBoard[] = [];
  for (const list of mirror.lists) {
    const rows = list.rows.filter((row) => row.id > 0);
    if (rows.length === 0) continue;
    const topThree: LeaderParticipant[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      rank: row.rank,
      ccode: row.ccode ?? undefined,
      teamId: row.teamId || undefined,
      teamName: row.teamName || undefined,
      value: row.value,
    }));
    boards.push({ header: list.title, topThree, participant: topThree[0] });
  }
  return boards;
}

/**
 * 兜底时的候选赛季（去重、显式参数优先）：上游索引 available → 已镜像榜单 → 已镜像积分榜。
 * 上游整站挂掉时，这几张本地表就是赛季选择器的全部依据。
 */
function mirrorSeasons(lid: number, requested?: string): string[] {
  const seasons: string[] = [];
  const push = (season?: string | null) => {
    const value = season?.trim();
    if (value && !seasons.includes(value)) seasons.push(value);
  };
  push(requested);
  for (const season of getLeagueSeasonIndex(lid)?.available ?? []) push(season);
  for (const season of listLeagueLeaderSeasons(lid)) push(season);
  for (const season of listLeagueSeasons(lid)) push(season);
  return seasons;
}

/**
 * 上游取不到联赛数据时（整站挂掉 / FM_FORCE_FAIL 演练 / 老赛季 502），用本地回填的
 * 瘦身存档拼一个页面能直接渲染的 payload：details（联赛元数据）+ 可选积分榜
 * （league_seasons）+ 可选球员榜（league_leaders）。打上 localMirror 标记后页面会
 * 显示「本地存档」提示条。数据来自 scripts/seed-history.mjs 与 scripts/seed-leaders.mjs。
 */
function mirrorPayload(id: string, season?: string): Payload | null {
  const lid = Number(id);
  if (!Number.isInteger(lid) || lid <= 0) return null;

  const candidates = mirrorSeasons(lid, season);
  // 优先选有球员榜的赛季（演练 / 整站挂掉时首屏要能看到球员榜），其次有积分榜的。
  const selected =
    candidates.find((s) => getLeagueLeaders(lid, s) !== null) ??
    candidates.find((s) => getLeagueSeason(lid, s) !== null);
  if (!selected) return null;

  const stored = getLeagueSeason(lid, selected);
  const blocks = Array.isArray(stored?.table)
    ? (stored.table as unknown as Payload["table"])
    : undefined;
  const table = blocks && blocks.length > 0 ? blocks : undefined;
  const boards = mirroredBoards(lid, selected);
  const index = getLeagueSeasonIndex(lid);
  const meta = getLeague(lid);
  const latest = index?.available[0] ?? selected;
  const seasonList =
    index && index.available.length > 0
      ? index.available
      : Array.from(
          new Set([...listLeagueLeaderSeasons(lid), ...listLeagueSeasons(lid)]),
        ).sort((a, b) => b.localeCompare(a));

  const payload: Payload = {
    details: {
      id: lid,
      type: "league",
      name: meta?.name ?? `League ${lid}`,
      shortName: meta?.name ?? undefined,
      selectedSeason: selected,
      latestSeason: latest,
      country: meta?.ccode ?? undefined,
      isCurrentSeason: false,
    },
    localMirror: true,
  };
  if (table) payload.table = table;
  if (boards.length > 0) payload.stats = { players: boards };
  if (seasonList.length > 0) payload.allAvailableSeasons = seasonList;
  return payload;
}

/** 赛季选择器选项：上游给全量就用上游；否则用榜单镜像 + 历史积分榜镜像并集兜底。 */
function seasonOptions(id: number, data: Payload): string[] {
  if (data.allAvailableSeasons && data.allAvailableSeasons.length > 0) {
    return data.allAvailableSeasons;
  }
  const merged = new Set<string>();
  for (const season of listLeagueLeaderSeasons(id)) merged.add(season);
  for (const season of listLeagueSeasons(id)) merged.add(season);
  return Array.from(merged).sort((a, b) => b.localeCompare(a));
}

/**
 * 赛季状态。上游 2026-11 起不再下发 details.isCurrentSeason，旧代码按它判断会把
 * 进行中的 2026/2027 全写成「赛季已结束」。改用两个证据：
 * ① 选中的不是最新赛季 → 历史赛季；
 * ② 是最新赛季：还有未开打的比赛 → 进行中；比赛全部完赛 → 已结束（世界杯这类赛会制）。
 * 放在组件外是为了满足 react-hooks/purity（Date.now() 不能在渲染体里直接调）。
 */
function seasonStateOf(
  selected: string | undefined,
  latest: string | undefined,
  fixtures: { status?: { finished?: boolean; utcTime?: string } }[],
  mirror: boolean,
): string {
  if (mirror) return "";
  if (selected && latest && selected !== latest) return "赛季已结束";
  if (fixtures.length === 0) return "进行中";
  const now = Date.now();
  const hasUpcoming = fixtures.some((m) => {
    if (m.status?.finished) return false;
    const t = Date.parse(m.status?.utcTime ?? "");
    return Number.isFinite(t) && t > now;
  });
  return hasUpcoming ? "进行中" : "赛季已结束";
}

/**
 * 带赛季的联赛数据。指定赛季时若上游 404 / 参数不被支持，退回默认（最新）赛季；
 * 连默认赛季也取不到（整站故障 / FM_FORCE_FAIL 演练）时，用本地镜像兜底而不是 404。
 */
async function loadLeague(id: string, season?: string): Promise<Payload> {
  const base = `data/leagues?id=${encodeURIComponent(id)}`;
  if (season) {
    try {
      const data = await fmCached<Payload>(`${base}&season=${encodeURIComponent(season)}`, {
        revalidate: 300,
      });
      try {
        // 写库节流：同一联赛-赛季 60 秒内只写一次。
        if (shouldIngest(`league:${id}:${season ?? ""}`)) {
          ingestLeaguePayload(data, id);
          // 顺手写穿赛季索引（赛季选择器 / 历届冠军的本地兜底）
          writeSeasonIndexMirror(id, data);
        }
      } catch {
        /* 本地镜像失败不影响页面 */
      }
      return data;
    } catch {
      /* 赛季参数无效 / 上游挂掉 — 先看本地历史赛季 + 榜单镜像 */
      const mirrored = mirrorPayload(id, season);
      if (mirrored) return mirrored;
    }
  }
  try {
    const data = await fmCached<Payload>(base, {
      revalidate: 300,
      // Round 38 热修：FotMob JSON API 401 时用联赛页 HTML 的 __NEXT_DATA__ 兜底
      // （联赛页 pageProps 本身就是 Payload，没有 fallback 包装）。
      pageFallback: { path: `/leagues/${id}`, pick: (pp) => pp ?? null },
    });
    try {
      if (shouldIngest(`league:${id}:${season ?? ""}`)) {
        ingestLeaguePayload(data, id);
        writeSeasonIndexMirror(id, data);
      }
    } catch {
      /* 本地镜像失败不影响页面 */
    }
    return data;
  } catch {
    /* 上游整站不可用：本地镜像（积分榜 + 球员榜 + 赛季列表）兜底，避免 404 */
    const mirrored = mirrorPayload(id, season);
    if (mirrored) return mirrored;
    throw new Error("league data unavailable");
  }
}

/** 分组赛的单个小组块 */
type GroupBlock = {
  leagueName?: string;
  pageUrl?: string;
  legend?: LeagueLegend[];
  table?: Record<string, LeagueTableRow[]>;
};

function toTables(record: Record<string, LeagueTableRow[]> = {}) {
  return {
    all: record.all ?? [],
    home: record.home ?? [],
    away: record.away ?? [],
    form: record.form ?? [],
    xg: record.xg ?? [],
  };
}

/** "Grp. A" → "A 组"；"Best 3rd placed teams" → 中文 */
function groupLabel(name?: string): string {
  if (!name) return "小组";
  const m = name.match(/^Grp\.?\s*(.+)$/i);
  if (m) return `${m[1]} 组`;
  if (/best 3rd/i.test(name)) return "成绩最好的小组第三";
  return name;
}

/** 小组 id（如 920741）等无效输入时上游返回空 payload：必须有 details 才算有效联赛。 */
function isLeaguePayload(d: Payload | null | undefined): d is Payload {
  return Boolean(d && d.details && typeof d.details.name === "string");
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; tab?: string[] }>;
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const { id } = await params;
  const season = readSeason(await searchParams);
  let d: Payload | null = null;
  try {
    d = await loadLeague(id, season);
  } catch {
    d = null;
  }
  // Round 35：loading.tsx 先流式输出骨架会让后续 notFound() 失去 404 状态码，
  // 因此存在性判断提前到 metadata（此时 Next 尚未 flush 首屏）。
  if (!isLeaguePayload(d)) notFound();
  return {
    title: `${zhLeague(d.details.name)} ${d.details.selectedSeason} — 积分榜、赛程与数据 `,
    description: `${zhLeague(d.details.name)} ${d.details.selectedSeason} 赛季积分榜、赛程、射手榜与转会动态。`,
  };
}

export default async function LeaguePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; tab?: string[] }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id, tab } = await params;
  const season = readSeason(await searchParams);
  const active = tab?.[0] ?? "overview";

  let data: Payload;
  try {
    data = await loadLeague(id, season);
  } catch {
    notFound();
  }

  // 小组 id（如 920741）上游会返回空 payload：给 404，不要 500
  if (!isLeaguePayload(data)) notFound();

  const d = data.details;
  const block = data.table?.[0];
  const tables = toTables(block?.data?.table);
  const legend = block?.data?.legend;
  const form = block?.teamForm;
  // 世界杯 / 欧洲杯这类分组赛没有 data.table，而是 data.tables: [{ leagueName: "Grp. A", table }]
  const groupBlocks =
    (block?.data as unknown as { tables?: GroupBlock[] } | undefined)?.tables ?? [];
  const fixtures = data.fixtures?.allMatches ?? [];
  const upstreamBoards = data.stats?.players ?? [];
  // 上游该赛季没给球员榜（或整页来自本地镜像）时，用 league_leaders 镜像兜底。
  const boards =
    upstreamBoards.length > 0
      ? upstreamBoards
      : mirroredBoards(d.id, d.selectedSeason);
  const transfers = data.transfers?.data ?? [];

  /** 当前联赛的球队 id 集合：上游转会流是跨联赛混排的，按它过滤出「与本联赛有关」的记录。 */
  const leagueTeamIds = (() => {
    const ids = new Set<number>();
    for (const block of data.table ?? []) {
      for (const rows of Object.values(block?.data?.table ?? {})) {
        for (const row of rows ?? []) {
          const id = Number(row?.id);
          if (Number.isFinite(id) && id > 0) ids.add(id);
        }
      }
    }
    for (const m of data.fixtures?.allMatches ?? []) {
      for (const t of [m.home, m.away]) {
        const id = Number(t?.id);
        if (Number.isFinite(id) && id > 0) ids.add(id);
      }
    }
    return [...ids];
  })();

  const seasonState = seasonStateOf(d.selectedSeason, d.latestSeason, fixtures, !!data.localMirror);

  const seasons = seasonOptions(d.id, data);

  // 淘汰赛对阵图：上游只有杯赛给 playoff，普通联赛是 null
  const playoff = data.playoff ?? null;
  const hasBracket =
    !!playoff &&
    ((playoff.rounds ?? []).some((r) => (r.matchups?.length ?? 0) > 0) ||
      !!playoff.bronzeFinal);

  // 赛季只在用户显式选择时才进 URL，保持默认链接干净
  const qs = season ? `?season=${encodeURIComponent(season)}` : "";
  const leagueHref = (key: string) =>
    key === "overview" ? `/leagues/${id}/overview${qs}` : `/leagues/${id}/${key}${qs}`;

  const overviewFixtures = (() => {
    if (!fixtures.length) return [];
    const firstIdx = data.fixtures?.firstUnplayedMatch?.firstUnplayedMatchIndex ?? 0;
    const start = Math.max(0, firstIdx - 6);
    return fixtures.slice(start, start + 14);
  })();

  const tabDefs = hasBracket
    ? [...TABS.slice(0, 4), BRACKET_TAB, ...TABS.slice(4)]
    : TABS;
  const tabs = tabDefs.map((t) => ({
    ...t,
    href: leagueHref(t.key),
  }));

  return (
    <div className="fm-page md:mt-4 league-console b2-rail-page">
      <div className="league-console-shell overflow-clip">
        {/* league header：赛季选择器与关注星标的命中区（fm-hit 44）落在 py-3 的留白里 */}
        <div className="league-console-head">
          <LeagueLogo
            id={d.id}
            name={zhLeague(d.name)}
            size={44}
            className="size-11 object-contain"
          />
          <div className="min-w-0 flex-1">
            <p className="league-console-kicker">
              <span>LEAGUE</span>
              <span aria-hidden>·</span>
              <span>{d.country ? zhCcode(d.country) : "—"}</span>
              <span aria-hidden>·</span>
              <span className="tabular-nums">{d.id}</span>
            </p>
            <h1 className="truncate fs-20 font-bold">{zhLeague(d.name)}</h1>
            <p className="mt-1 flex items-center gap-1 truncate fs-13 text-ink-4">
              <span className="truncate">{seasonState}</span>
              {d.selectedSeason && d.selectedSeason !== d.latestSeason ? (
                <span className="shrink-0 rounded-[3px] border border-line px-1.5 fs-12 font-semibold text-ink-3">
                  历史赛季
                </span>
              ) : null}
            </p>
          </div>
          <Suspense fallback={<SeasonPillStatic label={d.selectedSeason} />}>
            <LeagueSeasonPicker seasons={seasons} selected={d.selectedSeason} />
          </Suspense>
          <FavStar kind="league" id={d.id} name={d.name} label={zhLeague(d.name)} size={19} />
        </div>

        <div className="league-console-kpis" role="group" aria-label="赛事统计">
          <div>
            <span className="league-console-kpi-label">参赛队</span>
            <strong className="tabular-nums">{leagueTeamIds.length || "—"}</strong>
          </div>
          <div>
            <span className="league-console-kpi-label">场次</span>
            <strong className="tabular-nums">{fixtures.length || "—"}</strong>
          </div>
          <div>
            <span className="league-console-kpi-label">积分榜</span>
            <strong className="tabular-nums">{tables.all.length > 0 ? `${tables.all.length} 队` : "—"}</strong>
          </div>
          <div>
            <span className="league-console-kpi-label">球员榜</span>
            <strong className="tabular-nums">{boards.length || "—"}</strong>
          </div>
        </div>

        {data.localMirror && (
          <div className="mx-3 mb-2 mt-1 flex items-start gap-2 rounded-sm bg-hover px-3 py-2 fs-14 text-ink-3">
            <span className="shrink-0 font-semibold text-link">本地存档</span>
            <span>
              上游暂时取不到联赛数据，以下内容来自我们的夜间存档（积分榜与球员榜，不含赛程）。
            </span>
          </div>
        )}

        <TabsBar tabs={tabs} active={active} stickyTop={56} />

        <div className="fm-fade">
          {active === "overview" && (
            <div data-reveal className="pb-2 lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(360px,26%,430px)] lg:items-start lg:gap-4 lg:px-3">
              {tables.all.length > 0 && (
                <div className="min-w-0 lg:col-start-1 lg:row-start-1">
                  <SectionTitle>积分榜</SectionTitle>
                  <LeagueTable
                    tables={tables}
                    legend={legend}
                    form={form}
                    collapseAfter={8}
                  />
                  {/* 独立文字链接：链接本身撑到 44 高（不用伪元素外扩，免得盖住上一行） */}
                  <a
                    href={leagueHref("table")}
                    className="link-more fm-focus-inset flex min-h-row items-center justify-center lg:hidden"
                  >
                    查看完整积分榜 →
                  </a>
                </div>
              )}
              {tables.all.length === 0 && !hasBracket && (
                <div className="min-w-0 lg:col-start-1 lg:row-start-1">
                  <SectionTitle>赛事概览</SectionTitle>
                  <div className="m-3 break-words rounded-lg border border-line bg-card p-4 fs-14 text-ink-3 lg:mx-0">
                    本赛事为淘汰制杯赛，暂无联赛积分榜。
                    <br />
                    赛程与赛果见右侧；也可切换到「赛程」标签查看全部比赛。
                    <a
                      href={leagueHref("fixtures")}
                      className="fm-hit mt-2 block w-fit font-medium text-link hover:underline"
                    >
                      查看全部赛程 →
                    </a>
                  </div>
                </div>
              )}
              {overviewFixtures.length > 0 && (
                <div className="min-w-0 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-[110px]">
                  <SectionTitle>赛程与赛果</SectionTitle>
                  <FixturesList matches={overviewFixtures} />
                  <a
                    href={leagueHref("fixtures")}
                    className="link-more fm-focus-inset flex min-h-row items-center justify-center"
                  >
                    查看全部赛程 →
                  </a>
                </div>
              )}
              {boards.length > 0 && (
                <div className="min-w-0 lg:col-start-1 lg:row-start-2">
                  <SectionTitle>球员榜</SectionTitle>
                  <LeaderBoards boards={boards.slice(0, 6)} href={leagueHref("stats")} />
                </div>
              )}
            </div>
          )}

          {active === "fixtures" && <FixturesList matches={fixtures} />}

          {active === "table" &&
            (tables.all.length === 0 && groupBlocks.length > 0 ? (
              <div>
                {groupBlocks.map((g) => (
                  <div key={g.leagueName ?? g.pageUrl}>
                    <SectionTitle>{groupLabel(g.leagueName)}</SectionTitle>
                    <LeagueTable tables={toTables(g.table)} legend={g.legend} form={form} />
                  </div>
                ))}
              </div>
            ) : (
              <LeagueTable tables={tables} legend={legend} form={form} />
            ))}

          {active === "stats" && (
            <>
              <LeaderBoards boards={boards} href={leagueHref("stats")} />
              <SectionTitle>完整数据榜</SectionTitle>
              <LeagueStatsPanel leagueId={d.id} seasonName={d.selectedSeason} />
            </>
          )}

          {active === "transfers" && (
            <TransfersPanel transfers={transfers} teamIds={leagueTeamIds} />
          )}

          {active === "bracket" &&
            (playoff ? (
              <BracketPanel playoff={playoff} />
            ) : (
              <EmptyState compact title="该赛事暂无淘汰赛对阵图。" />
            ))}
        </div>
      </div>      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "转会与传闻", href: "/transfers" },
          { label: "FIFA 排名", href: "/fifaranking" },
          { label: "世界新闻", href: "/news" },
          { label: "全部联赛", href: "/all-leagues" },
        ]}
        more={[{ href: "/", label: "今日赛程" }]}
      />

    </div>
  );
}

/* 区块标题：页面 h1 是联赛名，区块用 h2（读屏可按标题跳转） */
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="league-console-sec">
      <span aria-hidden className="league-console-sec-mark" />
      {children}
    </h2>
  );
}
