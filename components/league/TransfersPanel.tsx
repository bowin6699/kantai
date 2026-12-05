"use client";

import Link from "next/link";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhPlayer } from "@/lib/zhPlayers";
import { EmptyState } from "@/components/ui/States";
import {
  clubName,
  feeLabel,
  filterByLeagueTeams,
  positionLabel,
  type TransferLike,
} from "@/lib/transferZh";

/** transfers.data 的真实结构（lib/leagueTypes 里的旧声明与线上不符，这里自己声明） */
export type LeagueTransfer = TransferLike & { name?: string; playerId?: number };

const isoDay = (iso?: string) => (iso ?? "").slice(0, 10);

function monthKey(iso?: string): string {
  const d = isoDay(iso);
  return d.length >= 7 ? d.slice(0, 7) : "";
}

function monthLabel(key: string): string {
  if (!key) return "日期待定";
  const [y, m] = key.split("-");
  return `${y}年${Number(m)}月`;
}

function shortDate(iso?: string): string {
  const d = isoDay(iso);
  return d.length >= 10 ? `${d.slice(5, 7)}-${d.slice(8, 10)}` : "—";
}

export function TransfersPanel({
  transfers,
  teamIds,
}: {
  transfers: LeagueTransfer[];
  /** 当前联赛的球队 id 集合：过滤掉混进来的其它联赛转会 */
  teamIds?: number[];
}) {
  const { lang } = useI18n();
  const all = (transfers ?? []).filter((t) => t && (t.name || t.fromClub || t.toClub));
  const list = filterByLeagueTeams(all, teamIds) as LeagueTransfer[];

  if (!list.length) {
    return (
      <EmptyState
        icon="⇄"
        title="本赛季暂无转会记录"
        hint="转会窗开启后，这里会显示该联赛的转入与转出，包含球员、双方俱乐部、费用与日期。"
      />
    );
  }

  const groups = new Map<string, LeagueTransfer[]>();
  for (const t of list) {
    const k = monthKey(t.transferDate);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }

  return (
    <div>
      <div className="flex items-center justify-between border-b border-line px-4 py-2 fs-14 text-ink-4">
        <span>本联赛转会动态</span>
        <span className="tabular-nums">共 {list.length} 笔</span>
      </div>

      {[...groups.entries()].map(([key, rows]) => (
        <div key={key || "unknown"}>
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <span className="fs-14 font-semibold text-ink-2">{monthLabel(key)}</span>
            <span className="fs-14 tabular-nums text-ink-4">{rows.length} 笔</span>
          </div>

          {rows.map((t, i) => {
            const from = clubName(t.fromClubFullName || t.fromClub, lang);
            const to = clubName(t.toClubFullName || t.toClub, lang);
            const pos = positionLabel(t.position);
            const fee = feeLabel(t, lang);
            const amount = fee.startsWith("€");
            const linked = Boolean(t.playerId);
            return (
              /*
                有球员页时整行可点（伸展链接：链接本身只包球员名，::after 铺满整行），
                读屏仍只读球员名；data-row 让行内链接不参与全局 hover 缩放。
              */
              <div
                key={`${t.playerId ?? t.name ?? "t"}-${i}`}
                data-row=""
                className={`group relative flex min-h-row items-center gap-3 border-t border-line-soft px-4 py-2 ${
                  linked ? "transition-colors hover:bg-hover active:bg-[var(--fm-press)]" : ""
                }`}
              >
                <span className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-full bg-hover">
                  {t.playerId ? (
                    <img
                      src={playerImage(t.playerId)}
                      alt=""
                      width={28}
                      height={28}
                      loading="lazy"
                      className="size-7 object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.visibility = "hidden";
                      }}
                    />
                  ) : null}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {t.playerId ? (
                      <Link
                        href={`/players/${t.playerId}`}
                        className="fm-focus-inset truncate fs-14 font-semibold text-ink after:absolute after:inset-0 after:content-[''] group-hover:underline"
                      >
                        {zhPlayer(t.name ?? "", lang) || "未知球员"}
                      </Link>
                    ) : (
                      <span className="truncate fs-14 font-semibold">
                        {zhPlayer(t.name ?? "", lang) || "未知球员"}
                      </span>
                    )}
                    {pos ? (
                      /* 位置签压在 hover 底上：文字用 ink-3（ink-4 只有 4.39:1） */
                      <span className="shrink-0 rounded-sm bg-hover px-1 fs-14 font-semibold text-ink-3">
                        {pos}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-1 flex items-center gap-1 fs-14 text-ink-3">
                    {t.fromClubId ? (
                      <img
                        src={teamLogo(t.fromClubId)}
                        alt=""
                        width={16}
                        height={16}
                        loading="lazy"
                        className="size-4 shrink-0 object-contain"
                      />
                    ) : null}
                    <span className="max-w-[38%] truncate">{from}</span>
                    <span aria-hidden className="text-ink-4 group-hover:text-ink-3">→</span>
                    <span className="sr-only">转至</span>
                    {t.toClubId ? (
                      <img
                        src={teamLogo(t.toClubId)}
                        alt=""
                        width={16}
                        height={16}
                        loading="lazy"
                        className="size-4 shrink-0 object-contain"
                      />
                    ) : null}
                    <span className="max-w-[38%] truncate font-semibold text-ink-2">{to}</span>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div
                    className={`fs-14 font-semibold tabular-nums ${
                      amount ? "text-ink" : "text-ink-4 group-hover:text-ink-3"
                    }`}
                  >
                    {fee}
                  </div>
                  <div className="fs-14 tabular-nums text-ink-4 group-hover:text-ink-3">
                    {shortDate(t.transferDate)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
