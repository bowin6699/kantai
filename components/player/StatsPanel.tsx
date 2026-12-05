"use client";

import { zhLeague } from "@/lib/zhNames";
import { useState } from "react";
import Link from "next/link";
import { SEG, SEG_GROUP, SectionTitle, segStyle } from "./ui";
import { EmptyState } from "@/components/ui/States";
import { clampPct, groupLabel, statLabelShort, statValueText } from "./labels";
import { AbilityBars } from "./AbilityBars";
import type { PlayerTraitsData, StatGroup } from "./types";

type Mode = "total" | "per90";

function Toggle({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <div
      role="group"
      aria-label="统计口径"
      className={SEG_GROUP}
    >
      <button
        type="button"
        data-p8="toggle-total"
        aria-pressed={mode === "total"}
        onClick={() => onChange("total")}
        className={SEG}
        style={segStyle(mode === "total")}
      >
        总计
      </button>
      <button
        type="button"
        data-p8="toggle-per90"
        aria-pressed={mode === "per90"}
        onClick={() => onChange("per90")}
        className={SEG}
        style={segStyle(mode === "per90")}
      >
        每 90 分钟
      </button>
    </div>
  );
}

export function StatsPanel({
  groups,
  season,
  league,
  playerId,
  traits,
}: {
  groups: StatGroup[];
  season?: string;
  league?: string;
  playerId: string | number;
  traits?: PlayerTraitsData | null;
}) {
  const [mode, setMode] = useState<Mode>("total");
  const total = groups.reduce((a, g) => a + (g.items?.length ?? 0), 0);

  if (total === 0) {
    return (
      <div data-p8="stats">
        <div data-p8="stats-empty">
          <EmptyState
            compact
            title="本赛季暂无深度数据"
            action={
              <Link
                href={`/players/${playerId}/overview`}
                className="fm-hit inline-flex items-center fs-14 font-semibold text-brand-text"
              >
                ← 返回概览
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const ctx = [season, zhLeague(league ?? "")].filter(Boolean).join(" · ");

  return (
    <div data-p8="stats">
      <div className="pcb-stath">
        <span className="pcb-src" aria-hidden>
          STA
        </span>
        <div className="pcb-stath-t">
          <p className="truncate fs-14 font-semibold text-ink-4">{ctx || "深度数据"}</p>
          <p className="mt-1 fs-14 text-ink-4">
            与同位置球员对比 · 右侧数字为百分位（0–100）
          </p>
        </div>
        <Toggle mode={mode} onChange={setMode} />
      </div>

      {/* 五维能力 + 特性：放在 41 项明细之上，先给结论再看明细 */}
      <AbilityBars groups={groups} traits={traits} />

      {groups.map((g, gi) => {
        const items = g.items ?? [];
        if (items.length === 0) return null;
        const gid = g.localizedTitleId ?? `g${gi}`;
        return (
          <section
            key={gid}
            data-p8={`group-${gid}`}
            className="mt-2 first:mt-1"
            style={gi > 0 ? { borderTop: "1px solid var(--fm-line)" } : undefined}
          >
            <SectionTitle src={gid.slice(0, 3).toUpperCase()}>{groupLabel(g)}</SectionTitle>
            <div className="pb-1">
              {items.map((item, i) => {
                const rawPct =
                  mode === "total" ? item.percentileRank : item.percentileRankPer90;
                const pct = clampPct(rawPct);
                const dim = pct < 25;
                return (
                  <div key={`${item.localizedTitleId ?? item.title ?? i}`} data-p8="stat-bar" className="px-4 py-1">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                        {statLabelShort(item)}
                      </span>
                      <span className="shrink-0 fs-14 font-semibold tabular-nums">
                        {statValueText(item, mode)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <span
                        aria-hidden
                        className="relative block h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-line-soft"
                      >
                        <span
                          className="absolute inset-y-0 left-0 rounded-full"
                          style={{
                            width: `${pct}%`,
                            background: "var(--fm-accent)",
                            opacity: dim ? 0.4 : 1,
                          }}
                        />
                      </span>
                      <span data-p8-pct className="w-6 shrink-0 text-right fs-14 tabular-nums text-ink-4">
                        {Math.round(pct)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
