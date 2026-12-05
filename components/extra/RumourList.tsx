"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { zhPosition } from "@/lib/positions";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhTeam } from "@/lib/zhNames";
import { Avatar } from "./Avatar";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState } from "@/components/ui/States";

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
      <EmptyState
        className="fm-fade"
        icon={
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M4 7h11l-2.4-2.4M4 7v10h11"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M20 17H9l2.4 2.4M20 17V7H9"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        }
        title="今日暂无转会传闻"
        hint="上游每日汇总一次传闻，通常在 UTC 0 点后更新；已官宣的转会仍可查看。"
        action={
          /* 层外的 a { color: inherit } 会盖过 text-* 工具类，所以颜色写在 style 上 */
          <Link
            href="/transfers"
            className="fm-press fm-hit-y inline-flex rounded-md px-4 py-2 fs-14 font-semibold"
            style={{ background: "var(--fm-ink)", color: "var(--fm-on-ink)" }}
          >
            查看转会记录
          </Link>
        }
      />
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
        <div aria-live="polite" aria-atomic="true">
          {q.trim() ? (
            <p className="mt-2 fs-14" style={{ color: "var(--fm-ink-4)" }}>
              筛选出 {filtered.length} / {rows.length} 条
            </p>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState compact className="py-14" title={`没有匹配「${q.trim()}」的传闻`} />
      ) : (
        filtered.map((r, i) => (
          <Link
            key={`${r.playerId}-${i}`}
            href={`/players/${r.playerId}`}
            className="hv fm-focus-inset flex min-h-row items-center gap-3 border-b px-4 py-2 transition-colors last:border-0 hover:bg-hover"
            style={{ borderColor: "var(--fm-line-soft)" }}
          >
            <Avatar
              src={r.playerId ? playerImage(r.playerId) : null}
              name={zhPlayer(r.name)}
              size={32}
            />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate fs-14 font-semibold">{zhPlayer(r.name)}</span>
                {r.position?.label ? (
                  <span
                    className="of-garnet-chip shrink-0 rounded-sm px-1 fs-14 font-semibold"
                  >
                    {zhPosition(r.position.label)}
                  </span>
                ) : null}
              </div>

              <div
                className="mt-1 flex items-center gap-1 fs-14"
                style={{ color: "var(--fm-ink-3)" }}
              >
                {r.fromClubId ? (
                  <Avatar
                    src={teamLogo(r.fromClubId)}
                    name={r.fromClub ? zhTeam(r.fromClub) : "?"}
                    size={16}
                    shape="square"
                  />
                ) : null}
                <span className="max-w-23 truncate">{r.fromClub ? zhTeam(r.fromClub) : "未知球队"}</span>
                <span className="shrink-0" style={{ color: "var(--fm-ink-3)" }}>
                  →
                </span>
                {r.toClubId ? (
                  <Avatar
                    src={teamLogo(r.toClubId)}
                    name={r.toClub ? zhTeam(r.toClub) : "?"}
                    size={16}
                    shape="square"
                  />
                ) : null}
                <span className="max-w-23 truncate">{r.toClub ? zhTeam(r.toClub) : "未知球队"}</span>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <div
                className="fs-14 font-semibold tabular-nums"
                style={{ color: "var(--fm-ink)" }}
              >
                {feeLabel(r)}
              </div>
              <div className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-3)" }}>
                {dateLabel(r.transferDate)}
              </div>
            </div>
          </Link>
        ))
      )}
    </div>
  );
}
