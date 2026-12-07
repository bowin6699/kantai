import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { fm } from "@/lib/fotmob";
import { fmCached } from "@/lib/entityData";
import type { FmLeague, FmTableRow } from "@/lib/fotmob";
import type { MatchDetail, MatchEvent, MatchInfoBox, StatItem } from "@/lib/matchTypes";
import { listMatchEvents } from "@/lib/db";
import { matchDetailsRevalidate, matchDetailsTtlMs } from "@/lib/matchTtl";
import { computeMatchFingerprint } from "@/lib/matchLiveSyncPure";
import { invalidateHotScheduleMicro } from "@/lib/matchesSingleflight";
import { shouldIngest } from "@/lib/ingestThrottle";
import { upsertMatchMeta } from "@/lib/venueDb";
import { ingestMatchDetails } from "@/lib/matchIngest";
import { MatchHeaderCard } from "@/components/match/MatchHeaderCard";
import { MatchLiveSync } from "@/components/match/MatchLiveSync";
import { BackupMatch } from "@/components/match/BackupMatch";
import { LocalMatch } from "@/components/match/LocalMatch";
import { localMatchExists } from "@/lib/sources/local";
import { getWeatherByCity } from "@/lib/sources/weather";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { TabsBar } from "@/components/match/TabsBar";
import { EventTimeline } from "@/components/match/EventTimeline";
import { AboutMatch, type MatchWeather } from "@/components/match/AboutMatch";
import { StatsPanel, StatBars, Empty } from "@/components/match/StatsPanel";
import { LineupPanel, ShotMap } from "@/components/match/LineupPanel";
import { H2HPanel, TablePanel } from "@/components/match/H2HPanel";
import { MomentumChart } from "@/components/match/MomentumChart";
import { HighlightSection } from "@/components/match/HighlightSection";
import { XGTimeline } from "@/components/match/XGTimeline";
import { PlayByPlay } from "@/components/match/PlayByPlay";
import {
  PlayerOfTheMatch,
  TopPlayers,
  Insights,
  TeamFormStrip,
  PenaltyShootout,
} from "@/components/match/DeepPanels";
import { OddsPanel } from "@/components/match/OddsPanel";
import { PredictionPanel } from "@/components/match/PredictionPanel";
// B 控制台比赛页样式层（只新增覆盖：记分牌 / 页签 / tiles / 统计行）
import "../../../../components/match/matchConsole.css";

/**
 * 比赛页：动态渲染（Round 37）。
 *
 * 之前是 ISR（`revalidate = 30`）：过期后 Next 先返回**旧页**、后台再生成，而重建
 * 只在请求到来时触发 —— 实测低流量场次会吐出 14 分钟前的快照（76' vs 上游 90'），
 * 刚开球点进来甚至会看到「未开赛」。现在改为 `force-dynamic`：每次请求现场渲染，
 * 数据新鲜度由进程内 SWR（`fmCached` + `matchDetailsRevalidate`）兜住：
 *   - 已完赛 FT：6h 内存缓存 → 点击仍秒开（Round 30 红线）
 *   - 进行中 / 开球前后 15 分钟：20s 内存缓存 + 20s Next Data Cache
 *   - 未开赛、历史：按 `matchDetailsRevalidate()` 分级
 * 客户端另有 `MatchLiveSync` 在开球窗口内静默补刷（未完赛才轮询，FT 零轮询）。
 */
export const dynamic = "force-dynamic";

/**
 * 上游 `infoBox.Stadium` / `infoBox.Referee` 比 `lib/matchTypes.ts` 声明的字段多：
 * 球场带 lat/long，裁判带 id/imgUrl/leagueId/stats。类型文件不在本轮改动范围，
 * 这里做局部转型，把多出来的字段交给 lib/venueDb.ts 落档。
 */
type StadiumUpstream = NonNullable<MatchInfoBox["Stadium"]> & {
  lat?: number;
  long?: number;
};
type RefereeUpstream = NonNullable<MatchInfoBox["Referee"]> & {
  id?: number;
  imgUrl?: string;
  leagueId?: number;
  leagueName?: string;
  stats?: unknown;
};
type InfoBoxUpstream = Omit<MatchInfoBox, "Stadium" | "Referee"> & {
  Stadium?: StadiumUpstream | null;
  Referee?: RefereeUpstream | null;
};

const TABS = [
  { key: "summary", labelKey: "summary" },
  { key: "lineups", labelKey: "lineups" },
  { key: "stats", labelKey: "stats" },
  { key: "table", labelKey: "table" },
  { key: "h2h", labelKey: "h2h" },
  { key: "playbyplay", labelKey: "playByPlay" },
];

/** 上游对未知 matchId 返回 200 空对象；有 general + header 才算有效比赛。 */
function isMatchDetail(d: MatchDetail | null | undefined): d is MatchDetail {
  return Boolean(d && d.general && d.header && d.general.homeTeam && d.general.awayTeam);
}

/**
 * 详情取数（Round 37 / 37.5）：走进程内 SWR 而不是 Full Route Cache。
 * TTL 由 `matchDetailsTtlMs()` 按「已完赛 6h / 进行中与开球窗口 20s / 其余分级」给出。
 *
 * Round 37.5（G2）：LIVE / 开球窗口（ttlMs ≤ 20s）额外加 60s 硬过期上限 ——
 * 起旧值也不能超过 60 秒，超过就必须同步回源，杜绝「冷置 20 分钟后首访仍是旧比分」。
 * 完赛 FT（6h）不传 staleMaxMs，保持 Round 30 秒开红线。
 */
async function loadMatchDetail(matchId: string): Promise<MatchDetail> {
  const ttlMs = matchDetailsTtlMs(matchId);
  return fmCached<MatchDetail>(`data/matchDetails?matchId=${matchId}`, {
    revalidate: matchDetailsRevalidate(matchId) ?? 20,
    ttlMs,
    ...(ttlMs <= 20_000 ? { staleMaxMs: 60_000 } : {}),
    // Round 40：上游 JSON 接口被 x-mas 门禁拦截（401）时，用比赛页 HTML 的
    // `__NEXT_DATA__.pageProps` 兜底 —— 它与 data/matchDetails 的返回结构同构
    // （general/header/nav/content/seo…，已逐键核对），常规 200 时完全不会走到这里。
    // 不引入 no-store：LIVE 20s / staleMax 60s 与 FT 6h 秒开语义保持不变；
    // `?cb=1` 只用于稳定 CDN 缓存键，HTML 侧仍是 60s 可缓存语义（一致带宽友好）。
    pageFallback: { path: `/match/${matchId}?cb=1`, pick: (pp) => pp },
  });
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ matchId: string; tab?: string[] }>;
}): Promise<Metadata> {
  const { matchId } = await params;
  let d: MatchDetail | null = null;
  try {
    d = await loadMatchDetail(matchId);
  } catch {
    d = null;
  }
  // Round 35：loading.tsx 先流式输出骨架后，页面里的 notFound() 只会得到 200/500。
  // 存在性判断提前到 metadata（Next 未 flush 首屏前抛 notFound 才有 404 状态码）；
  // 本地镜像里有的比赛仍允许渲染（LocalMatch 兜底）。
  if (!isMatchDetail(d)) {
    const n = Number(matchId);
    if (Number.isFinite(n) && n > 0 && localMatchExists(n)) return { title: "比赛" };
    notFound();
  }
  return {
    title: `${zhTeam(d.general.homeTeam.name)} vs ${zhTeam(d.general.awayTeam.name)}`,
    description: `${zhLeague(d.general.leagueName)} · ${d.header.status.scoreStr ?? "赛前"}`,
  };
}


/** `match_events` 行 → `EventTimeline` 消费的形状。 */
function dbEventsToTimeline(matchId: string, homeId: number, awayId: number): MatchEvent[] {
  let rows;
  try {
    rows = listMatchEvents(Number(matchId));
  } catch {
    return [];
  }
  return rows.map((e) => {
    const isSub = e.type === "Substitution";
    const outName = isSub && e.detail?.startsWith("out: ") ? e.detail.slice(5) : null;
    const inName = e.player_zh ?? e.player_name ?? "";
    const assist = e.detail?.startsWith("assist: ") ? e.detail.slice(8) : null;
    return {
      reactKey: `${e.minute ?? 0}-${e.type}-${e.player_id ?? 0}`,
      type: e.type,
      time: e.minute ?? 0,
      timeStr: e.minute ?? 0,
      isHome: e.team_id !== null && e.team_id === homeId,
      player: e.player_id ? { id: e.player_id, name: inName } : undefined,
      assistPlayer: assist ? { id: 0, name: assist } : null,
      nameStr: isSub ? inName : inName,
      swap: isSub ? [{ id: 0, name: inName }, { id: 0, name: outName ?? "" }] : null,
      card: e.type.includes("Card") ? (e.detail ?? e.type) : null,
      goalDescription: e.type === "Goal" ? (e.detail ?? null) : null,
      _awayId: awayId,
    } as MatchEvent;
  });
}

export default async function MatchPage({
  params,
}: {
  params: Promise<{ matchId: string; tab?: string[] }>;
}) {
  const { matchId, tab } = await params;
  const active = tab?.[0] ?? "summary";

  // 备用源（ESPN）的比赛 id 是负数：列表在 fotmob 挂掉时会给出 -espnEventId。
  if (matchId.startsWith("-")) {
    return <BackupMatch espnEventId={matchId.slice(1)} />;
  }

  let data: MatchDetail;
  try {
    data = await loadMatchDetail(matchId);
  } catch {
    // 主源挂了：优先用本地镜像（6.3 万场赛程 + 44 万条事件），再不行才 404
    const n = Number(matchId);
    if (Number.isFinite(n) && n > 0 && localMatchExists(n)) {
      return <LocalMatch matchId={n} />;
    }
    notFound();
  }

  // 上游未知 matchId 会返回 200 空对象：先校验再解构，避免 500 而不是软 404
  if (!isMatchDetail(data)) notFound();

  // Round 34：详情页已确认完赛 → 清掉热桶（今天/昨天）的列表微缓存，
  // 让首页下一次 30s 轮询立刻走新鲜上游，而不是继续显示「未结束」。
  if (data.header.status.finished) invalidateHotScheduleMicro();

  try {
    // 写库节流：同一场比赛 60 秒内只写一次，避免高频重渲染把 SQLite 写满。
    if (shouldIngest(`match:${matchId}`)) ingestMatchDetails(data);
  } catch {
    /* 本地镜像失败不影响页面 */
  }

  const { general, header, content } = data;

  // 球场/裁判档案：顺手把这场比赛详情里的 infoBox 落进本地档案表，
  // /stadium/{id}、/referee/{id} 独立页与「关于比赛」里的链接都靠它定位。
  // 上游低级别联赛经常整段缺失，失败也不影响比赛页渲染。
  let venueId: number | null = null;
  let refereeId: number | null = null;
  try {
    const infoBox = content.matchFacts?.infoBox as InfoBoxUpstream | undefined;
    const metaId = Number(matchId);
    if (Number.isInteger(metaId) && metaId > 0) {
      const meta = upsertMatchMeta(
        metaId,
        infoBox?.Stadium ?? null,
        infoBox?.Referee ?? null,
      );
      venueId = meta.venueId;
      refereeId = meta.refereeId;
    }
  } catch {
    /* 本地档案写入失败不影响比赛页 */
  }

  // MatchDetail.content 的类型里没有 weather，且本轮不改 lib/；这里做局部转型。
  const upstreamWeather = (content as { weather?: MatchWeather }).weather;
  // 天气主源是 fotmob；缺了就问 wttr.in（备用源）。城市用场馆城市（英文）即可。
  let weather = upstreamWeather;
  if (!weather) {
    const city = content.matchFacts?.infoBox?.Stadium?.city;
    if (city) {
      const w = await getWeatherByCity(city);
      if (w) {
        weather = {
          temperature: w.temperature,
          description: w.description,
          relativeHumidity: w.humidity,
          windSpeed: w.windKmph,
          windDirectionCardinal: w.windDir,
          apiUsed: "forecast",
        };
      }
    }
  }
  // 展示层统一用中文队名；事件流/最佳球员/关于比赛都消费这两个字符串
  const homeName = zhTeam(general.homeTeam.name);
  const awayName = zhTeam(general.awayTeam.name);
  const upstreamEvents: MatchEvent[] = content.matchFacts?.events?.events ?? [];
  // 上游 `matchDetails` 有时不给事件（低级别联赛/限流），本地镜像里有就从本地补。
  // `FORCE_LOCAL_EVENTS=1` 用于验证兜底路径。
  const events =
    upstreamEvents.length === 0 || process.env.FORCE_LOCAL_EVENTS === "1"
      ? dbEventsToTimeline(matchId, general.homeTeam.id, general.awayTeam.id)
      : upstreamEvents;

  /**
   * 权威 xG：取「数据」页同一份 stats 里的 expected_goals（Top stats 组）。
   * 射门图逐脚求和是 2.25/1.15，而官方给 2.22/1.12；赛况页与数据页必须同源。
   */
  const xgFromStats = (() => {
    type StatItem = { key?: string; title?: string; stats?: unknown[] };
    type Group = { key?: string; stats?: StatItem[] };
    const periods = (content.stats as { Periods?: Record<string, { stats?: Group[] }> } | undefined)
      ?.Periods;
    for (const group of periods?.All?.stats ?? []) {
      for (const item of group?.stats ?? []) {
        if (item?.key !== "expected_goals" || !Array.isArray(item.stats)) continue;
        const home = Number(item.stats[0]);
        const away = Number(item.stats[1]);
        if (Number.isFinite(home) && Number.isFinite(away)) return { home, away };
      }
    }
    return null;
  })();

  /**
   * 赛况页「关键数据」四行：与「数据」页同一份 content.stats.Periods.All，
   * 只按固定顺序挑控球 / 射门 / 射正 / 角球，缺哪项少哪行（不补零、不改口径）。
   */
  const summaryStatItems: StatItem[] = (() => {
    const groups = content.stats?.Periods?.All?.stats ?? [];
    const pool = groups.flatMap((g) => g.stats ?? []);
    const wanted = ["Ball possession", "Total shots", "Shots on target", "Corners"];
    return wanted
      .map((title) => pool.find((s) => s.title === title))
      .filter((s): s is StatItem => Boolean(s));
  })();

  // 未开赛时的紧凑提示（替代事件流的大块空态）
  const kickoffDate = new Date(general.matchTimeUTCDate);
  const kickoffLabel = `${kickoffDate.getMonth() + 1}月${kickoffDate.getDate()}日 ${String(
    kickoffDate.getHours(),
  ).padStart(2, "0")}:${String(kickoffDate.getMinutes()).padStart(2, "0")} 开球`;

  // league table only when that tab is open (864KB endpoint — keep it lazy)
  let tableRows: FmTableRow[] = [];
  if (active === "table") {
    try {
      const lg = await fm<FmLeague>(`data/leagues?id=${general.leagueId}`, {
        revalidate: 300,
      });
      tableRows = lg.table?.[0]?.data?.table?.all ?? [];
    } catch {
      tableRows = [];
    }
  }

  const tabs = TABS.map((t) => ({
    ...t,
    href:
      t.key === "summary"
        ? `/match/${matchId}`
        : `/match/${matchId}/${t.key}`,
  }));

  // Round 37.5（G1）：服务端先用同一套纯函数算出首屏内容指纹，交给客户端作为
  // 「内容是否变化」的比较基准 —— 首屏挂载后第一次轮询若与它一致就完全不刷新。
  const initialFingerprint = computeMatchFingerprint({
    status:
      header.status.reason?.short ??
      (header.status.cancelled ? "CANCELLED" : null),
    started: header.status.started,
    finished: header.status.finished,
    homeScore: header.teams?.[0]?.score,
    awayScore: header.teams?.[1]?.score,
    minuteText: header.status.liveTime?.short,
  });

  const infoBox = content.matchFacts?.infoBox;
  // 视频/集锦位只在已完赛时出现（HighlightSection 自身还有「无集锦则不渲染」的判断）
  const showVideo = Boolean(header.status.finished);

  return (
    <div className="fm-page mcb md:mt-4">
      <div className="mcb-frame">
        <MatchHeaderCard
          general={general}
          header={header}
          pendingVAR={data.hasPendingVAR}
          stadium={infoBox?.Stadium?.name ?? null}
          city={infoBox?.Stadium?.city ?? null}
          referee={infoBox?.Referee?.text ?? null}
        />
        {/* Round 37 / 37.5：开球窗口内静默补刷 + 指纹变化才刷新；已完赛（FT）内部直接 no-op */}
        <MatchLiveSync
          matchId={matchId}
          kickoffIso={header.status.utcTime ?? general.matchTimeUTCDate ?? null}
          started={Boolean(header.status.started)}
          finished={Boolean(header.status.finished)}
          initialFingerprint={initialFingerprint}
        />
        <TabsBar tabs={tabs} active={active} stickyTop={56} numbered />

        {active === "summary" && (
          <>
            {/* 视频位归属第一个页签（01 赛况/概览）：只在这里出现，其他页签不再显示 */}
            {showVideo ? (
              <div className="mcb-video">
                <div className="mcb-th">
                  <span className="src">VID</span>
                  <b>视频</b>
                  <span className="meta">HLS · 集锦</span>
                </div>
                <Suspense fallback={null}>
                  <HighlightSection general={general} header={header} />
                </Suspense>
              </div>
            ) : null}

            <div className="mcb-grid two">
              {/* 主栏：时间轴 → 动量 → 射门图 → xG 走势 */}
              <div className="mcb-col">
                <div className="mcb-tile">
                  <EventTimeline
                    events={events}
                    homeName={homeName}
                    awayName={awayName}
                    note={!header.status.started ? kickoffLabel : undefined}
                  />
                </div>

                {summaryStatItems.length ? (
                  <div className="mcb-tile">
                    <StatBars
                      items={summaryStatItems}
                      homeName={homeName}
                      awayName={awayName}
                    />
                  </div>
                ) : null}

                {content.momentum?.main?.data?.length ? (
                  <div className="mcb-tile">
                    <MomentumChart
                      data={content.momentum.main.data}
                      homeName={homeName}
                      awayName={awayName}
                    />
                  </div>
                ) : null}

                {content.shotmap?.shots?.length ? (
                  <div className="mcb-tile">
                    <ShotMap
                      shots={content.shotmap.shots}
                      homeId={general.homeTeam.id}
                      awayId={general.awayTeam.id}
                      homeName={homeName}
                      awayName={awayName}
                    />
                  </div>
                ) : null}

                {content.shotmap?.shots?.length ? (
                  <div className="mcb-tile">
                    <XGTimeline
                      shots={content.shotmap.shots}
                      homeId={general.homeTeam.id}
                      homeName={homeName}
                      awayName={awayName}
                      xg={xgFromStats}
                    />
                  </div>
                ) : null}
              </div>

              {/* 侧栏：赛前模型/赔率 → 点球 → 最佳球员 → 数据洞察 → 近期战绩 */}
              <div className="mcb-col">
                {/* 赛前：模型预测 + 赔率（都已完赛/无数据时自行隐藏） */}
                <PredictionPanel matchId={matchId} />
                <OddsPanel matchId={matchId} />
                <PenaltyShootout events={events} />
                {content.matchFacts?.playerOfTheMatch ? (
                  <PlayerOfTheMatch player={content.matchFacts.playerOfTheMatch} />
                ) : null}
                <TopPlayers
                  home={content.matchFacts?.topPlayers?.homeTopPlayers ?? []}
                  away={content.matchFacts?.topPlayers?.awayTopPlayers ?? []}
                  homeName={homeName}
                  awayName={awayName}
                />
                <Insights
                  items={content.matchFacts?.insights ?? []}
                  teams={[
                    { id: general.homeTeam.id, name: homeName },
                    { id: general.awayTeam.id, name: awayName },
                  ]}
                />
                <TeamFormStrip
                  home={content.matchFacts?.teamForm?.[0] ?? []}
                  away={content.matchFacts?.teamForm?.[1] ?? []}
                  homeName={homeName}
                  awayName={awayName}
                />
              </div>
            </div>

            {/* 比赛信息（场地 / 天气 / 裁判）放最后一条通栏，窄屏也不会挤成两行 */}
            <div className="mcb-grid">
              <div className="mcb-col">
                <AboutMatch
                  info={content.matchFacts?.infoBox}
                  weather={weather}
                  venueId={venueId}
                  refereeId={refereeId}
                />
              </div>
            </div>
          </>
        )}

        {active === "lineups" && (
          <div className="mcb-grid">
            <div className="mcb-col">
              <div className="mcb-tile">
                {content.lineup ? (
                  <LineupPanel lineup={content.lineup} />
                ) : (
                  <Empty label="阵容尚未公布" />
                )}
              </div>
            </div>
          </div>
        )}

        {active === "stats" && (
          <div className="mcb-grid">
            <div className="mcb-col">
              <div className="mcb-tile">
                {content.stats ? (
                  <StatsPanel
                    stats={content.stats}
                    homeName={homeName}
                    awayName={awayName}
                  />
                ) : (
                  <Empty label="暂无数据" />
                )}
              </div>
            </div>
          </div>
        )}

        {active === "table" && (
          <div className="mcb-grid">
            <div className="mcb-col">
              <div className="mcb-tile">
                <TablePanel
                  rows={tableRows}
                  highlight={[general.homeTeam.id, general.awayTeam.id]}
                  leagueId={general.leagueId}
                />
              </div>
            </div>
          </div>
        )}

        {active === "h2h" && (
          <div className="mcb-grid">
            <div className="mcb-col">
              <div className="mcb-tile">
                <H2HPanel matches={content.h2h?.matches ?? []} />
              </div>
            </div>
          </div>
        )}

        {active === "playbyplay" && (
          <div className="mcb-grid">
            <div className="mcb-col">
              <div className="mcb-tile">
                <PlayByPlay
                  events={events}
                  homeName={homeName}
                  awayName={awayName}
                  live={header.status.started && !header.status.finished}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
