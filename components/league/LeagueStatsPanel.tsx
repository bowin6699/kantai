"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { boardLabel } from "@/components/league/LeaguePanels";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/States";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import type {
  LeagueStatRow,
  LeagueStatType,
  LeagueStatsMeta,
} from "@/lib/leagueStats";
import { formatStat } from "@/lib/statFormat";

/*
  与联赛页头部的赛季选择器同一套：视觉高度 36（控件档；shadcn 默认尺寸的 36 高本来就压过了
  旧的 26px 定高），fm-hit 把命中区补到 44；深色下要压过 shadcn 自带的半透明深色底。
*/
const TRIGGER_CLASS =
  "fm-hit h-control shrink-0 gap-1 rounded-sm border-line bg-hover px-2 py-0 fs-14 font-semibold tabular-nums text-ink-2 dark:bg-hover dark:hover:bg-hover";
const CONTENT_CLASS = "rounded-lg border-line bg-card fs-14";
const ITEM_CLASS = "min-h-row-dense py-2 pr-6 fs-14 font-semibold";

type PositionKey = "all" | "gk" | "def" | "mid" | "att";

const POSITION_OPTIONS: { value: PositionKey; label: string }[] = [
  { value: "all", label: "全部位置" },
  { value: "gk", label: "门将" },
  { value: "def", label: "后卫" },
  { value: "mid", label: "中场" },
  { value: "att", label: "前锋" },
];

/** 上游 position 码：11 门将、30–39 后卫、60–79 中场、80+ 前锋 */
function positionBucket(position: number | null | undefined): PositionKey {
  if (position === 11) return "gk";
  if (position === null || position === undefined) return "all";
  if (position >= 30 && position <= 39) return "def";
  if (position >= 60 && position <= 79) return "mid";
  if (position >= 80) return "att";
  return "all";
}

/** 按上游 format/fractions 格式化数值，全部用中文习惯的单位。 */
function formatValue(
  value: number,
  format?: string,
  fractions?: number,
  statKey?: string,
): string {
  // 与球员页/联赛榜单共用一套：千分位、固定小数位、单位（km、km/h、%、€M、分钟）
  // statKey 传上游统计字段名（如 minutes_played），formatStat 靠它判断是否加「分钟」。
  return formatStat({
    statValue: value,
    statFormat: format,
    fractions: fractions ?? null,
    localizedTitleId: statKey ?? null,
  });
}

function formatNumber(value: number, digits: number): string {
  const safeDigits = Math.min(Math.max(digits, 0), 4);
  const [intPart, decPart] = value.toFixed(safeDigits).split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart ? `${grouped}.${decPart}` : grouped;
}

type MetaResponse = {
  ok?: boolean;
  reason?: string;
  seasons?: { seasonId?: number; name?: string }[];
  playerStats?: { name?: string; title?: string }[];
  teamStats?: { name?: string; title?: string }[];
  defaultSeasonId?: number;
};

type TableResponse = {
  ok?: boolean;
  reason?: string;
  rows?: LeagueStatRow[];
};

/* 加载 / 失败统一走 components/ui/States（骨架行自带 role=status + aria-busy） */
function RowsSkeleton() {
  return <SkeletonRows rows={10} label="榜单加载中" className="px-3 py-2" />;
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return <ErrorState compact title="数据加载失败" retryLabel="重新加载" onRetry={onRetry} />;
}

export function LeagueStatsPanel({
  leagueId,
  seasonName,
}: {
  leagueId: number;
  /** 联赛页当前选中的赛季名（如 2026/2027），用于对齐默认赛季 */
  seasonName?: string;
}) {
  const { lang } = useI18n();

  const [type, setType] = useState<LeagueStatType>("players");
  const [stat, setStat] = useState("");
  const [seasonId, setSeasonId] = useState<number | null>(null);
  const [position, setPosition] = useState<PositionKey>("all");
  const [metaReload, setMetaReload] = useState(0);
  const [rowsReload, setRowsReload] = useState(0);

  /* 用「请求 key + 结果」建模，避免在 effect 里同步 setState 触发级联渲染 */
  const metaKey = `${leagueId}:${seasonName ?? ""}:${metaReload}`;
  const [metaResult, setMetaResult] = useState<{
    key: string;
    meta: LeagueStatsMeta | null;
  } | null>(null);
  const loadedMeta = metaResult?.key === metaKey ? metaResult.meta : null;

  const tableKey =
    loadedMeta && seasonId !== null && stat
      ? `${leagueId}:${seasonId}:${type}:${stat}:${rowsReload}`
      : "";
  const [tableResult, setTableResult] = useState<{
    key: string;
    rows: LeagueStatRow[] | null;
  } | null>(null);
  const loadedTable = tableKey && tableResult?.key === tableKey ? tableResult : null;
  const loading = tableKey !== "" && loadedTable === null;
  const error = loadedTable !== null && loadedTable.rows === null;
  const rows = loadedTable?.rows ?? null;

  /* 1) 元数据：赛季列表 + 球员/球队统计项 */
  useEffect(() => {
    let alive = true;

    const load = async () => {
      try {
        const res = await fetch(`/api/league-stats?meta=1&leagueId=${leagueId}`, {
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as MetaResponse | null;
        if (!res.ok || !data?.ok) throw new Error("meta");
        const seasons = (Array.isArray(data.seasons) ? data.seasons : [])
          .map((s) => ({ seasonId: Number(s.seasonId), name: String(s.name ?? "") }))
          .filter((s) => Number.isFinite(s.seasonId) && s.seasonId > 0 && s.name);
        const playerStats = (Array.isArray(data.playerStats) ? data.playerStats : [])
          .map((s) => ({ name: String(s.name ?? ""), title: String(s.title ?? s.name ?? "") }))
          .filter((s) => s.name);
        const teamStats = (Array.isArray(data.teamStats) ? data.teamStats : [])
          .map((s) => ({ name: String(s.name ?? ""), title: String(s.title ?? s.name ?? "") }))
          .filter((s) => s.name);
        if (!seasons.length || !playerStats.length) throw new Error("empty");
        if (!alive) return;

        const wanted = seasonName ? seasons.find((s) => s.name === seasonName) : undefined;
        const nextSeasonId = wanted?.seasonId || data.defaultSeasonId || seasons[0].seasonId;

        setMetaResult({
          key: metaKey,
          meta: { seasons, playerStats, teamStats, defaultSeasonId: nextSeasonId },
        });
        setType("players");
        setStat(playerStats[0].name);
        setSeasonId(nextSeasonId);
        setPosition("all");
      } catch {
        if (alive) setMetaResult({ key: metaKey, meta: null });
      }
    };
    void load();

    return () => {
      alive = false;
    };
  }, [leagueId, seasonName, metaKey]);

  /* 2) 当前赛季 + 类型 + 统计项对应的完整榜单 */
  useEffect(() => {
    if (!tableKey || seasonId === null) return;

    let alive = true;
    const controller = new AbortController();
    const url =
      `/api/league-stats?leagueId=${leagueId}` +
      `&seasonId=${seasonId}&type=${type}&stat=${encodeURIComponent(stat)}`;

    const load = async () => {
      try {
        const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
        const data = (await res.json().catch(() => null)) as TableResponse | null;
        if (!res.ok || !data?.ok) throw new Error("table");
        if (!alive) return;
        setTableResult({ key: tableKey, rows: Array.isArray(data.rows) ? data.rows : [] });
      } catch (err) {
        if (!alive) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setTableResult({ key: tableKey, rows: null });
      }
    };
    void load();

    return () => {
      alive = false;
      controller.abort();
    };
  }, [leagueId, seasonId, type, stat, tableKey]);

  const stats = type === "teams" ? loadedMeta?.teamStats ?? [] : loadedMeta?.playerStats ?? [];
  const hasPositions = !!rows?.some((row) => row.position !== null && row.position !== undefined);
  const showPositionFilter = type === "players" && !loading && hasPositions;

  const visibleRows = useMemo(() => {
    if (!rows) return [];
    if (type !== "players" || position === "all" || !hasPositions) return rows;
    return rows.filter((row) => positionBucket(row.position) === position);
  }, [rows, type, position, hasPositions]);

  const changeType = (next: LeagueStatType) => {
    if (next === type || !loadedMeta) return;
    setType(next);
    setPosition("all");
    const list = next === "teams" ? loadedMeta.teamStats : loadedMeta.playerStats;
    setStat(list[0]?.name ?? "");
  };

  const changeStat = (name: string) => {
    if (name === stat) return;
    setStat(name);
    setPosition("all");
  };

  if (!loadedMeta) {
    if (metaResult?.key === metaKey && metaResult.meta === null) {
      return <LoadError onRetry={() => setMetaReload((n) => n + 1)} />;
    }
    return <RowsSkeleton />;
  }

  return (
    <section aria-label="完整数据榜" className="px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <div className="flex min-w-0 items-center gap-2">
            {/* 分段控件：外框 36（控件档），段按钮视觉 28，fm-hit 补到 44 */}
            <div className="flex h-control shrink-0 items-center gap-1 rounded-md bg-hover p-1">
              {(
                [
                  { key: "players", label: "球员" },
                  { key: "teams", label: "球队" },
                ] as const
              ).map((item) => {
                const active = type === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => changeType(item.key)}
                    aria-pressed={active}
                    className={`fm-hit h-7 rounded-sm px-2 fs-14 font-semibold transition-colors ${
                      active ? "bg-card text-ink shadow-elev-1" : "text-ink-3"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* 横滑条会裁掉命中区伪元素：上下留 8px，32 高的 chip 加 fm-hit 后完整落在容器内 */}
            <div className="fm-no-scrollbar min-w-0 flex-1 overflow-x-auto md:overflow-visible">
              <div className="flex w-max items-center gap-2 py-2 md:w-auto md:flex-wrap">
                {stats.map((entry) => {
                  const active = entry.name === stat;
                  return (
                    <button
                      key={entry.name}
                      type="button"
                      onClick={() => changeStat(entry.name)}
                      aria-pressed={active}
                      title={entry.title}
                      className={`fm-hit fm-focus-inset h-chip shrink-0 whitespace-nowrap rounded-full border px-3 fs-14 font-semibold transition-colors ${
                        active ? "border-brand bg-hover text-brand-text" : "border-line text-ink-2"
                      }`}
                    >
                      {boardLabel(entry.title)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Select
            value={seasonId === null ? undefined : String(seasonId)}
            onValueChange={(value) => setSeasonId(Number(value))}
          >
            <SelectTrigger className={TRIGGER_CLASS} aria-label="选择赛季">
              {/* 与联赛页头部赛季选择器一致：显式给出选中项文字，水合前也不会只剩箭头（HIG L6） */}
              <SelectValue>
                {loadedMeta.seasons.find((season) => season.seasonId === seasonId)?.name}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end" className={CONTENT_CLASS}>
              {loadedMeta.seasons.map((season) => (
                <SelectItem
                  key={season.seasonId}
                  value={String(season.seasonId)}
                  className={ITEM_CLASS}
                >
                  {season.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {showPositionFilter && (
            <Select
              value={position}
              onValueChange={(value) => setPosition(value as PositionKey)}
            >
              <SelectTrigger className={TRIGGER_CLASS} aria-label="筛选位置">
                <SelectValue>
                  {POSITION_OPTIONS.find((option) => option.value === position)?.label}
                </SelectValue>
              </SelectTrigger>
              <SelectContent align="end" className={CONTENT_CLASS}>
                {POSITION_OPTIONS.map((option) => (
                  <SelectItem
                    key={option.value}
                    value={option.value}
                    className={ITEM_CLASS}
                  >
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {loading ? (
        <RowsSkeleton />
      ) : error ? (
        <LoadError onRetry={() => setRowsReload((n) => n + 1)} />
      ) : visibleRows.length === 0 ? (
        <EmptyState compact title="暂无数据" />
      ) : (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-left fs-14 font-semibold text-ink-3">
                <th className="w-9 py-2 pl-1 pr-1 font-semibold">名次</th>
                <th className="py-2 pr-2 font-semibold">{type === "players" ? "球员" : "球队"}</th>
                {type === "players" && (
                  <th className="hidden py-2 pr-2 font-semibold sm:table-cell">球队</th>
                )}
                <th className="w-20 py-2 pr-1 text-right font-semibold">数值</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, index) => {
                const isPlayer = type === "players";
                const href = isPlayer
                  ? `/players/${row.id}`
                  : `/teams/${row.teamId}/overview`;
                const displayName = isPlayer ? zhPlayer(row.name, lang) : zhTeam(row.name, lang);
                const teamName = row.teamName ? zhTeam(row.teamName, lang) : "";
                const subValue = row.subValue;
                const showSub = subValue !== undefined && subValue !== 0;

                return (
                  <tr key={`${row.id}-${index}`} className="border-t border-line">
                    <td className="py-1 pl-1 pr-1 fs-14 font-semibold tabular-nums text-ink-3">
                      {row.rank}
                    </td>
                    <td className="py-0 pr-2">
                      {/* 链接撑到行高 ≥44（单行球队名原来只有 24 高） */}
                      <Link
                        href={href}
                        className="fm-focus-inset flex min-h-row-dense min-w-0 items-center gap-2 py-1 transition-opacity hover:opacity-75"
                      >
                        <span className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-hover">
                          <img
                            src={isPlayer ? playerImage(row.id) : teamLogo(row.teamId)}
                            alt=""
                            width={24}
                            height={24}
                            loading="lazy"
                            className={
                              isPlayer ? "size-6 rounded-full object-cover" : "size-4 object-contain"
                            }
                            onError={(e) => {
                              e.currentTarget.style.visibility = "hidden";
                            }}
                          />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate fs-14 font-semibold">{displayName}</span>
                          {isPlayer && teamName && (
                            <span className="block truncate fs-14 text-ink-3 sm:hidden">
                              {teamName}
                            </span>
                          )}
                        </span>
                      </Link>
                    </td>
                    {isPlayer && (
                      <td className="hidden py-1 pr-2 fs-14 text-ink-2 sm:table-cell">
                        {teamName || "—"}
                      </td>
                    )}
                    <td className="py-1 pr-1 text-right">
                      <span className="block fs-14 font-semibold tabular-nums">
                        {formatValue(row.value, row.format, row.fractions, stat)}
                      </span>
                      {showSub && (
                        <span className="block fs-14 tabular-nums text-ink-3" title={row.subTitle}>
                          {formatValue(subValue, row.subFormat, row.subFractions)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
