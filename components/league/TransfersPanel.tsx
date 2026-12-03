"use client";

import Link from "next/link";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhPlayer } from "@/lib/zhPlayers";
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
      <div className="px-4 py-14 text-center">
        <div
          className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full fs-16 font-semibold"
          style={{ background: "var(--fm-hover)", color: "var(--fm-ink-4, var(--fm-ink-3))" }}
        >
          ⇄
        </div>
        <p className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          本赛季暂无转会记录
        </p>
        <p className="mx-auto mt-1 max-w-[300px] fs-14 leading-relaxed" style={{ color: "var(--fm-ink-4, var(--fm-ink-3))" }}>
          转会窗开启后，这里会显示该联赛的转入与转出，包含球员、双方俱乐部、费用与日期。
        </p>
      </div>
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
      <div
        className="flex items-center justify-between border-b px-4 py-2 fs-14"
        style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-4, var(--fm-ink-3))" }}
      >
        <span>本联赛转会动态</span>
        <span className="tabular-nums">共 {list.length} 笔</span>
      </div>

      {[...groups.entries()].map(([key, rows]) => (
        <div key={key || "unknown"}>
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
              {monthLabel(key)}
            </span>
            <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4, var(--fm-ink-3))" }}>
              {rows.length} 笔
            </span>
          </div>

          {rows.map((t, i) => {
            const from = clubName(t.fromClubFullName || t.fromClub, lang);
            const to = clubName(t.toClubFullName || t.toClub, lang);
            const pos = positionLabel(t.position);
            const fee = feeLabel(t, lang);
            const amount = fee.startsWith("€");
            return (
              <div
                key={`${t.playerId ?? t.name ?? "t"}-${i}`}
                className="flex items-center gap-2.5 border-t px-4 py-2"
                style={{ borderColor: "var(--fm-line-soft, var(--fm-line))" }}
              >
                <span
                  className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full"
                  style={{ background: "var(--fm-hover)" }}
                >
                  {t.playerId ? (
                    <img
                      src={playerImage(t.playerId)}
                      alt=""
                      width={28}
                      height={28}
                      loading="lazy"
                      className="h-7 w-7 object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.visibility = "hidden";
                      }}
                    />
                  ) : null}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {t.playerId ? (
                      <Link
                        href={`/players/${t.playerId}`}
                        className="truncate fs-14 font-semibold hover:underline"
                        style={{ color: "var(--fm-ink)" }}
                      >
                        {zhPlayer(t.name ?? "", lang) || "未知球员"}
                      </Link>
                    ) : (
                      <span className="truncate fs-14 font-semibold">
                        {zhPlayer(t.name ?? "", lang) || "未知球员"}
                      </span>
                    )}
                    {pos ? (
                      <span
                        className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold"
                        style={{ background: "var(--fm-hover)", color: "var(--fm-ink-4, var(--fm-ink-3))" }}
                      >
                        {pos}
                      </span>
                    ) : null}
                  </div>

                  <div
                    className="mt-0.5 flex items-center gap-1 fs-14"
                    style={{ color: "var(--fm-ink-3)" }}
                  >
                    {t.fromClubId ? (
                      <img
                        src={teamLogo(t.fromClubId)}
                        alt=""
                        width={13}
                        height={13}
                        loading="lazy"
                        className="h-[13px] w-[13px] shrink-0 object-contain"
                      />
                    ) : null}
                    <span className="max-w-[38%] truncate">{from}</span>
                    <span style={{ color: "var(--fm-ink-4, var(--fm-ink-3))" }}>→</span>
                    {t.toClubId ? (
                      <img
                        src={teamLogo(t.toClubId)}
                        alt=""
                        width={13}
                        height={13}
                        loading="lazy"
                        className="h-[13px] w-[13px] shrink-0 object-contain"
                      />
                    ) : null}
                    <span className="max-w-[38%] truncate font-semibold" style={{ color: "var(--fm-ink-2)" }}>
                      {to}
                    </span>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div
                    className="fs-14 font-semibold tabular-nums"
                    style={{ color: amount ? "var(--fm-ink)" : "var(--fm-ink-4, var(--fm-ink-3))" }}
                  >
                    {fee}
                  </div>
                  <div className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4, var(--fm-ink-3))" }}>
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
