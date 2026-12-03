"use client";

import Link from "next/link";
import { PlayerAvatar } from "./PlayerAvatar";
import { zhPlayer } from "@/lib/zhPlayers";
import { clubName, euro } from "@/lib/transferZh";
import { zhTeamRow } from "@/lib/zhTeamShort";
import { useI18n } from "@/lib/i18n";
import type { TransferItem } from "./types";

const GROUP_ZH: { key: string; label: string; hint: string }[] = [
  { key: "Players in", label: "转入", hint: "加盟" },
  { key: "Players out", label: "转出", hint: "离队" },
  { key: "Contract extension", label: "续约", hint: "留队" },
];

/** €145.0m / 租借 / 自由转会 / 未披露 —— 上游只用 feeText 区分 */
function feeText(t: TransferItem): string {
  const v = t.fee?.value;
  /* 与联赛转会页/球员页统一：大写简写 €45M / €689K */
  if (typeof v === "number" && v > 0) return euro(v);
  const text = (t.fee?.feeText ?? "").toLowerCase();
  if (text === "contract extension") return "续约";
  if (t.onLoan || text === "on loan") return "租借";
  if (text === "free") return "自由转会";
  if (text === "undisclosed") return "未披露";
  if (text === "loan fee") return "租借费";
  return "—";
}

/** 上游日期是 ISO 串，取前 10 位（UTC 日历日，与联赛转会页一致） */
function dayOf(iso?: string): string {
  const day = (iso ?? "").slice(0, 10);
  return day.length >= 10 ? day.slice(5) : "";
}

export function TeamTransfersPanel({
  data,
}: {
  data?: Record<string, TransferItem[]> | null;
}) {
  const { lang } = useI18n();
  /* 窄列里的短名：先出中文全名（clubName），再剥「足球俱乐部/足球会/俱乐部」后缀，
     与首页电视模式（components/match/MatchRow.tsx）用同一套 zhTeamRow 逻辑，避免截断。 */
  const short = (name?: string | null) => zhTeamRow(clubName(name), lang);

  const groups = GROUP_ZH.map((g) => ({
    ...g,
    items: Array.isArray(data?.[g.key]) ? (data![g.key] as TransferItem[]) : [],
  })).filter((g) => g.items.length > 0);

  if (!groups.length)
    return (
      <div className="px-4 py-12 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        暂无转会记录
      </div>
    );

  return (
    <div className="px-3 pb-3">
      {groups.map((g) => {
        const shown = g.items.slice(0, 14);
        const rest = g.items.length - shown.length;
        return (
          <section
            key={g.key}
            className="mt-2.5 overflow-hidden rounded-[8px] border"
            style={{ borderColor: "var(--fm-line)" }}
          >
            <div
              className="flex items-baseline justify-between border-b px-2.5 py-[5px]"
              style={{ borderColor: "var(--fm-line-soft)", background: "var(--fm-hover)" }}
            >
              <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-3)" }}>
                {g.label}
                <span className="ml-1 font-normal" style={{ color: "var(--fm-ink-4)" }}>
                  {g.hint}
                </span>
              </span>
              <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                {g.items.length} 笔
              </span>
            </div>

            {shown.map((t, i) => (
              <Link
                key={`${t.playerId ?? t.name}-${i}`}
                href={(t as { playerId?: number }).playerId ? `/players/${(t as { playerId?: number }).playerId}` : "#"}
                className="hv-line flex h-[32px] items-center border-b px-2.5 last:border-0"
                style={{ borderColor: "var(--fm-line-soft)" }}
              >
                <span data-zoom-inner className="flex h-full min-w-0 flex-1 items-center gap-2">
                <PlayerAvatar id={t.playerId ?? 0} name={zhPlayer(t.name)} size={20} />
                <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                  {zhPlayer(t.name)}
                </span>
                <span
                  className="hidden min-w-0 max-w-[210px] shrink truncate fs-14 sm:block"
                  style={{ color: "var(--fm-ink-4)" }}
                  title={
                    g.key === "Contract extension"
                      ? `${clubName(t.toClub)} · 续约`
                      : `${clubName(t.fromClub)} → ${clubName(t.toClub)}`
                  }
                >
                  {g.key === "Contract extension"
                    ? `${short(t.toClub)} · 续约`
                    : `${short(t.fromClub)} → ${short(t.toClub)}`}
                </span>
                <span
                  className="w-[58px] shrink-0 text-right fs-14 font-semibold tabular-nums"
                  style={{ color: "var(--fm-ink-2)" }}
                >
                  {g.key === "Contract extension" && t.toDate
                    ? `至 ${t.toDate.slice(0, 4)}`
                    : feeText(t)}
                </span>
                <span
                  className="w-[46px] shrink-0 whitespace-nowrap text-right fs-14 tabular-nums"
                  style={{ color: "var(--fm-ink-4)" }}
                >
                  {dayOf(t.transferDate ?? t.fromDate)}
                </span>
                </span>
              </Link>
            ))}

            {rest > 0 && (
              <div
                className="px-2.5 py-1.5 text-center fs-14 tabular-nums"
                style={{ color: "var(--fm-ink-4)" }}
              >
                另有 {rest} 笔未展开
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
