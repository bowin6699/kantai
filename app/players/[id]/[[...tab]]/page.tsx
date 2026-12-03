import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { fm, teamLogo } from "@/lib/fotmob";
import { fmCached } from "@/lib/entityData";
import { PlayerAvatar } from "@/components/team/PlayerAvatar";
import type { PlayerInfoItem } from "@/components/team/types";
import { PlayerTabs } from "@/components/player/PlayerTabs";
import { OverviewPanel } from "@/components/player/OverviewPanel";
import { StatsPanel } from "@/components/player/StatsPanel";
import { PitchPanel } from "@/components/player/PitchPanel";
import { MatchesPanel } from "@/components/player/MatchesPanel";
import { CareerPanel } from "@/components/player/CareerPanel";
import { FOOT_ZH, TITLE_ZH, posZh, transferZh } from "@/components/player/labels";
import type { PlayerDataExt } from "@/components/player/types";

import { zhTeam } from "@/lib/zhNames";
import { zhCountry } from "@/lib/zhCountries";
import { zhPlayer } from "@/lib/zhPlayers";
import { ingestPlayerPayload } from "@/lib/ingest";
import { scrapePlayerStats } from "@/lib/fotmob";
import {
  encodeCareerPayload,
  getPlayerCareer,
  needsCareerRefresh,
  slimCareer,
  upsertPlayerCareer,
  type PlayerCareerRecord,
} from "@/lib/careerDb";

/**
 * 兜底必须"逐请求"判断上游是否可用：ISR 缓存命中时根本不会走到 fm()，
 * 演练 / 上游故障期间页面看到的仍是旧缓存，就不会出现「本地存档」。
 * 上游取数本身仍有 fm() 的 revalidate 缓存（playerData 1 小时），
 * force-dynamic 只影响页面壳的渲染，不会放大上游压力。
 */
export const dynamic = "force-dynamic";

/* --------------------------------- 路由 ---------------------------------- */

const TABS = ["overview", "stats", "matches", "career"] as const;
type TabKey = (typeof TABS)[number];

/** 未知 tab 与多段路径一律回落到 overview（保持 200，不引入 404） */
function resolveTab(tab?: string[]): TabKey {
  if (!tab || tab.length !== 1) return "overview";
  return (TABS as readonly string[]).includes(tab[0]) ? (tab[0] as TabKey) : "overview";
}

/* -------------------------------- 属性行 --------------------------------- */

function infoRows(p: { playerInformation?: PlayerInfoItem[] }): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  for (const item of p.playerInformation ?? []) {
    const title = item.title ?? "";
    const v = item.value;
    if (!v) continue;

    let value = "";
    const fb = v.fallback;
    if (typeof fb === "string" || typeof fb === "number") {
      value = String(fb);
    } else if (v.dateValue) {
      value = v.dateValue.slice(0, 10);
    } else if (fb && typeof fb === "object") {
      const utc = (fb as { utcTime?: string }).utcTime;
      if (utc) value = utc.slice(0, 10);
    }
    if (!value && typeof v.numberValue === "number") value = String(v.numberValue);
    if (!value || value === "[object Object]") continue;

    if (title === "Preferred foot") value = FOOT_ZH[value.toLowerCase()] ?? value;
    // 上游身价字符串是小写后缀（€159.3m），全站统一成大写 M/K/B
    if (value.startsWith("€")) {
      value = value.replace(/^€\s*([\d.,]+)\s*([mkb])$/i, (_, n: string, u: string) => `€${n}${u.toUpperCase()}`);
    }
    if (title === "Country" || title === "Citizenship") value = zhCountry(value);
    if (title === "Age") value = `${value} 岁`;

    const label = TITLE_ZH[title] ?? title;
    if (!label) continue;
    rows.push({ label, value });
  }
  return rows;
}

/* --------------------------------- 页面 ---------------------------------- */

/**
 * 缓存穿透：上游取到完整 playerData 之后顺手存一份生涯存档。
 * 写入失败绝不影响页面；存档还新鲜时跳过，避免 force-dynamic 下每个请求都写库。
 */
function archivePlayerData(p: PlayerDataExt): void {
  try {
    if (!needsCareerRefresh(p.id)) return;
    upsertPlayerCareer(p.id, p.name?.trim() || String(p.id), encodeCareerPayload(slimCareer(p)));
  } catch {
    /* 本地镜像失败不影响页面 */
  }
}

/**
 * 把本地存档拼回页面需要的 `PlayerDataExt` 形状。
 *
 * 只覆盖 hero / 属性行 / 生涯 tab 用到的字段；overview / stats / matches
 * 面板在兜底模式下渲染为空态，不伪造数据。
 */
function playerFromArchive(record: PlayerCareerRecord): PlayerDataExt {
  const d = record.payload;
  return {
    id: record.playerId,
    name: record.name,
    primaryTeam: d.primaryTeam,
    positionDescription: d.positionDescription,
    isCaptain: d.isCaptain,
    playerInformation: d.playerInformation,
    careerHistory: d.careerHistory,
    trophies: d.trophies,
    statSeasons: d.statSeasons,
    marketValues: d.marketValues,
  };
}

/**
 * 上游对未知 / 非法 id 返回 `200 null`（不是 404），`fm()` 不会抛错，
 * 所以必须自己守卫，否则后续解构会抛 TypeError → 500。
 * `cache()` 让 metadata 与页面共用同一次取数。
 */
const getPlayer = cache(async (id: string) => {
  const p = await fmCached<PlayerDataExt>(`data/playerData?id=${id}`, {
    revalidate: 3600,
    // Round 38 热修：FotMob JSON API 401 时用球员页 HTML 的 __NEXT_DATA__ 兜底，
    // payload 在 pageProps.fallback["player:{id}"]。
    pageFallback: {
      path: `/players/${id}`,
      pick: (pp) =>
        (pp as { fallback?: Record<string, PlayerDataExt> } | null)?.fallback?.[
          `player:${id}`
        ] ?? null,
    },
  });
  if (!p || typeof p.id !== "number") return null;
  // 上游 2026-11 起把详细统计从 playerData 里拿走了，页面内联数据里还有一份。
  // 抓取失败只丢 stats tab，不能让整页 404（也不影响生涯存档）。
  let player = p;
  if (!p.firstSeasonStats) {
    try {
      const stats = await scrapePlayerStats<NonNullable<PlayerDataExt["firstSeasonStats"]>>(id);
      if (stats) player = { ...p, firstSeasonStats: stats };
    } catch {
      /* 统计详情是增强数据，失败时保留基础资料 */
    }
  }
  archivePlayerData(player);
  return player;
});

/** 正常球员必须有数字 id；否则一律 404 */
function isPlayer(p: PlayerDataExt | null): p is PlayerDataExt {
  return Boolean(p) && typeof p?.id === "number";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  let p: PlayerDataExt | null = null;
  try {
    p = await getPlayer(id);
  } catch {
    p = null;
  }

  if (!isPlayer(p)) {
    // 上游对未知 id 返回 200 null；若本地有存档，仍允许页面渲染（演练/上游故障）
    let archived: PlayerCareerRecord | null = null;
    try {
      archived = getPlayerCareer(Number(id));
    } catch {
      archived = null;
    }
    // Round 35：`loading.tsx` 会先把骨架流式刷给浏览器，页面再抛 notFound() 时
    // HTTP 状态已经定成 200（软 404，SEO 与门禁都不过）。在 metadata 阶段先判
    // 存不存在——metadata 不解析完 Next 不会 flush 首屏，此时 notFound() 能拿到
    // 真正的 404 状态码。`getPlayer` 由 React `cache()` 包裹，与页面共用同一次取数。
    if (!archived) notFound();
    const name = zhPlayer(archived.name.trim()) || "球员";
    return {
      title: `${name} — 球员资料与数据 `,
      description: `${name} 的赛季数据、近期比赛与技术特点。`,
    };
  }

  const name = zhPlayer(p.name?.trim() || "") || "球员";
  return {
    title: `${name} — 球员资料与数据 `,
    description: `${name} 的赛季数据、近期比赛与技术特点。`,
  };
}

export default async function PlayerPage({
  params,
}: {
  params: Promise<{ id: string; tab?: string[] }>;
}) {
  const { id, tab } = await params;
  const active = resolveTab(tab);
  // 明显非法的 id 在取数前就判 404：`loading.tsx` 会把骨架先流式输出，
  // 但这段判定在首个 await 之前，仍有机会在 Next flush 首屏前抛出 notFound()。
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0 || numericId > 5_000_000) notFound();

  let p: PlayerDataExt | null = null;
  // 上游整体取不到（FM_FORCE_FAIL 演练 / 403 / 5xx / 断网）时退回本地存档
  let archived: PlayerCareerRecord | null = null;
  try {
    p = await getPlayer(id);
  } catch {
    archived = getPlayerCareer(Number(id));
    if (!archived) notFound();
    p = playerFromArchive(archived);
  }
  if (!isPlayer(p)) notFound();

  // 存档页不重复写镜像表；正常路径上把 payload 落进 players 等本地表
  if (!archived) {
    try {
      ingestPlayerPayload(p);
    } catch {
      /* 本地镜像失败不影响页面 */
    }
  }

  const rows = infoRows(p);
  const name = zhPlayer(p.name?.trim() || "") || "球员";
  const teamId = p.primaryTeam?.teamId;
  const teamName = p.primaryTeam?.teamName ?? "";
  const position = posZh(p.positionDescription?.primaryPosition?.label);

  const recent = p.recentMatches ?? [];

  const mainIds = new Set((p.mainLeague?.stats ?? []).map((s) => s.localizedTitleId));
  const isKeeper =
    mainIds.has("goals_conceded") ||
    mainIds.has("saved_penalties") ||
    (p.firstSeasonStats?.keeperShotmap?.length ?? 0) > 0;

  const groups = (p.firstSeasonStats?.statsSection?.items ?? []).filter(
    (g) => (g.items?.length ?? 0) > 0,
  );

  const careerItems = p.careerHistory?.careerItems ?? {};
  const seniorSeasons = careerItems["senior"]?.seasonEntries ?? [];
  const nationalSeasons = careerItems["national team"]?.seasonEntries ?? [];
  const teamEntries = careerItems["senior"]?.teamEntries ?? [];
  // 教练（isCoach: true）的执教履历在 `careerItems.coach`，球员履历里没有
  const coachEntries = careerItems["coach"]?.teamEntries ?? [];
  // 兜底页把存档里的转会记录也列出来（正常页面的球队履历已带转会标签）
  const archivedTransfers = archived?.payload.transfers ?? [];

  return (
    <div className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5">
      {archived ? (
        <div
          data-p8="local-archive"
          className="mx-4 mb-2 rounded-[10px] border px-3 py-2 fs-14 font-semibold leading-relaxed md:mx-0"
          style={{
            borderColor: "var(--fm-line)",
            background: "var(--fm-hover)",
            color: "var(--fm-ink-2)",
          }}
        >
          本地存档 · 上游暂时取不到，以下数据来自我们缓存的存档
        </div>
      ) : null}
      {/* hero + 属性：卡片上半段（sticky 不能放在 overflow-hidden 里，故 tab 栏单独成段） */}
      <section
        className="fm-glass overflow-clip md:rounded-t-[10px] md:rounded-b-[10px]"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        <div className="flex items-center gap-3.5 px-4 py-4">
          <PlayerAvatar id={p.id} name={name} size={68} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate fs-20 font-semibold leading-tight">{name}</h1>
            <div
              className="mt-1 flex items-center gap-1.5 fs-14"
              style={{ color: "var(--fm-ink-3)" }}
            >
              {teamId ? (
                <img
                  src={teamLogo(teamId)}
                  alt=""
                  width={15}
                  height={15}
                  className="h-[15px] w-[15px] object-contain"
                />
              ) : null}
              {teamId ? (
                <Link href={`/teams/${teamId}/overview`} className="truncate">
                  {zhTeam(teamName)}
                </Link>
              ) : (
                <span className="truncate">{zhTeam(teamName)}</span>
              )}
              {position && (
                <>
                  <span style={{ color: "var(--fm-ink-4)" }}>·</span>
                  <span className="shrink-0">{position}</span>
                </>
              )}
              {p.isCaptain ? (
                <span
                  className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold"
                  style={{ background: "var(--fm-ink-2)", color: "var(--fm-card)" }}
                >
                  队长
                </span>
              ) : null}
            </div>
          </div>
          <Link
            href={`/compare?p1=${p.id}`}
            className="shrink-0 rounded-full border px-2.5 py-1 fs-14 font-semibold transition-opacity hover:opacity-75"
            style={{ borderColor: "var(--fm-line)", color: "var(--link)" }}
            data-p8="compare-link"
            title="与另一位球员对比本赛季数据"
          >
            对比
          </Link>
        </div>

        {/* 属性：两列网格，label 固定宽、value 左对齐（同一列内左边缘恒定） */}
        {rows.length > 0 && (
          <div
            className="grid grid-cols-2 gap-x-4 border-t px-4 py-1.5"
            style={{ borderColor: "var(--fm-line)" }}
          >
            {rows.map((r, i) => (
              <div
                key={`${r.label}-${i}`}
                className="grid grid-cols-[60px_1fr] items-baseline gap-1.5 py-[5px]"
                style={{
                  borderBottom:
                    rows.length % 2 === 1 && i === rows.length - 1
                      ? "none"
                      : "1px solid var(--fm-line-soft)",
                }}
              >
                <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
                  {r.label}
                </span>
                <span className="truncate fs-14 font-semibold tabular-nums">
                  {r.value}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <PlayerTabs playerId={p.id} active={active} />

      <div
        data-p8={`tab-${active}`}
        className="fm-fade md:rounded-b-[10px] md:border md:border-t-0"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        {active === "overview" ? <OverviewPanel p={p} playerId={p.id} /> : null}

        {active === "stats" ? (
          <>
            <StatsPanel
              groups={groups}
              season={p.mainLeague?.season}
              league={p.mainLeague?.leagueName}
              playerId={p.id}
              traits={p.traits}
            />
            <div className="mt-1" style={{ borderTop: "1px solid var(--fm-line)" }}>
              <PitchPanel
                shots={p.firstSeasonStats?.shotmap ?? []}
                keeperShots={p.firstSeasonStats?.keeperShotmap ?? []}
                heat={p.firstSeasonStats?.heatmap?.coordinates ?? []}
                isKeeper={isKeeper}
              />
            </div>
          </>
        ) : null}

        {active === "matches" ? <MatchesPanel matches={recent} /> : null}

        {active === "career" ? (
          <>
            <CareerPanel
              senior={seniorSeasons}
              national={nationalSeasons}
              teams={teamEntries}
              coach={coachEntries}
              trophies={p.trophies?.playerTrophies ?? []}
              values={p.marketValues?.values ?? []}
            />
            {archived && archivedTransfers.length > 0 ? (
              <section data-p8="local-transfers" className="px-4 pb-4">
                <h2
                  className="mb-2 mt-1 fs-14 font-semibold"
                  style={{ color: "var(--fm-ink-2)" }}
                >
                  转会记录
                </h2>
                <div className="space-y-1.5">
                  {archivedTransfers.map((t, i) => {
                    const fee = transferZh(t.feeText);
                    return (
                      <div
                        key={`${t.transferDate ?? ""}-${t.fromClubId ?? i}-${i}`}
                        className="flex items-center gap-2 fs-14"
                      >
                        <span className="min-w-0 flex-1 truncate font-semibold">
                          {zhTeam(t.fromClub) || "—"} → {zhTeam(t.toClub) || "—"}
                        </span>
                        <span
                          className="shrink-0 tabular-nums"
                          style={{ color: "var(--fm-ink-4)" }}
                        >
                          {t.transferDate ?? ""}
                        </span>
                        {fee ? (
                          <span
                            className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold"
                            style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
                          >
                            {fee}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
