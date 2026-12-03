"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { zhPosition } from "@/lib/positions";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhTeam } from "@/lib/zhNames";
import { Avatar } from "./Avatar";
import { SearchInput } from "@/components/ui/SearchInput";

export interface RumourRow {
  name: string;
  playerId: number;
  position?: { label?: string; key?: string };
  transferDate: string;
  fromClub?: string;
  fromClubId?: number;
  toClub?: string;
  toClubId?: number;
  fee?: { feeText?: string; value?: number | null };
  transferType?: { text?: string };
}

const SKIP_FEE_TEXT = /^(fee|transfer_fee|unknown|n\/a)$/i;

function trimZero(n: number): string {
  return n.toFixed(1).replace(/\.0$/, "");
}

function money(v: number): string {
  if (v >= 1_000_000_000) return `€${trimZero(v / 1_000_000_000)}B`;
  if (v >= 1_000_000) return `€${trimZero(v / 1_000_000)}M`;
  if (v >= 1_000) return `€${trimZero(v / 1_000)}K`;
  return `€${v}`;
}

function feeLabel(row: RumourRow): string {
  const text = (row.fee?.feeText ?? "").trim();
  const lower = text.toLowerCase();
  const value = row.fee?.value ?? null;

  if (row.transferType?.text === "loan" || lower.includes("loan")) return "租借";
  if (lower.includes("free")) return "自由转会";
  if (lower.includes("undisclosed")) return "未公开";
  if (typeof value === "number" && value > 0) return money(value);
  if (!text || SKIP_FEE_TEXT.test(text)) return "转会费未公开";
  return text;
}

function dateLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function RumourList({ rows }: { rows: RumourRow[] }) {
  const [q, setQ] = useState("");

  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return rows;
    return rows.filter((r) =>
      [r.name, r.fromClub ?? "", r.toClub ?? "", r.position?.label ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(k),
    );
  }, [rows, q]);

  if (rows.length === 0) {
    return (
      <div className="fm-fade px-6 py-14 text-center">
        <div
          className="mx-auto grid h-12 w-12 place-items-center rounded-full"
          style={{ background: "var(--fm-hover)" }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M4 7h11l-2.4-2.4M4 7v10h11"
              stroke="var(--fm-ink-4)"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M20 17H9l2.4 2.4M20 17V7H9"
              stroke="var(--fm-ink-4)"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <p className="mt-3 fs-16 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          今日暂无转会传闻
        </p>
        <p
          className="mx-auto mt-1 max-w-[300px] fs-14 leading-relaxed"
          style={{ color: "var(--fm-ink-4)" }}
        >
          上游每日汇总一次传闻，通常在 UTC 0 点后更新；已官宣的转会仍可查看。
        </p>
        <Link
          href="/transfers"
          className="mt-4 inline-block rounded-full px-4 py-1.5 fs-14 font-semibold"
          style={{ background: "var(--color-brand)", color: "var(--fm-on-ink)" }}
        >
          查看转会记录
        </Link>
      </div>
    );
  }

  return (
    <div className="fm-fade">
      <div className="px-4 pb-2">
        <SearchInput
          value={q}
          onChange={setQ}
          placeholder="搜索球员 / 俱乐部"
          ariaLabel="搜索球员或俱乐部"
        />
        {q.trim() ? (
          <p className="mt-1.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
            筛选出 {filtered.length} / {rows.length} 条
          </p>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <p className="px-4 py-14 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
          没有匹配「{q.trim()}」的传闻
        </p>
      ) : (
        filtered.map((r, i) => (
          <Link
            key={`${r.playerId}-${i}`}
            href={`/players/${r.playerId}`}
            className="flex items-center gap-2.5 border-b px-4 py-2.5 transition-colors last:border-0 hover:bg-[var(--fm-hover)] hv"
            style={{ borderColor: "var(--fm-line-soft)" }}
          >
            <Avatar
              src={r.playerId ? playerImage(r.playerId) : null}
              name={zhPlayer(r.name)}
              size={32}
            />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate fs-14 font-semibold">{zhPlayer(r.name)}</span>
                {r.position?.label ? (
                  <span
                    className="of-garnet-chip shrink-0 rounded-[3px] px-1 fs-14 font-semibold"
                  >
                    {zhPosition(r.position.label)}
                  </span>
                ) : null}
              </div>

              <div
                className="mt-0.5 flex items-center gap-1 fs-14"
                style={{ color: "var(--fm-ink-3)" }}
              >
                {r.fromClubId ? (
                  <Avatar
                    src={teamLogo(r.fromClubId)}
                    name={r.fromClub ? zhTeam(r.fromClub) : "?"}
                    size={13}
                    shape="square"
                  />
                ) : null}
                <span className="max-w-[92px] truncate">{r.fromClub ? zhTeam(r.fromClub) : "未知球队"}</span>
                <span className="shrink-0" style={{ color: "var(--fm-ink-4)" }}>
                  →
                </span>
                {r.toClubId ? (
                  <Avatar
                    src={teamLogo(r.toClubId)}
                    name={r.toClub ? zhTeam(r.toClub) : "?"}
                    size={13}
                    shape="square"
                  />
                ) : null}
                <span className="max-w-[92px] truncate">{r.toClub ? zhTeam(r.toClub) : "未知球队"}</span>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <div
                className="fs-14 font-semibold tabular-nums"
                style={{ color: "var(--fm-ink)" }}
              >
                {feeLabel(r)}
              </div>
              <div className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                {dateLabel(r.transferDate)}
              </div>
            </div>
          </Link>
        ))
      )}
    </div>
  );
}
