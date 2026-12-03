"use client";

import { zhLeague } from "@/lib/zhNames";
import { useState } from "react";
import Link from "next/link";
import { FOCUS, SectionTitle, segStyle } from "./ui";
import { clampPct, groupLabel, statLabelShort, statValueText } from "./labels";
import { AbilityBars } from "./AbilityBars";
import type { PlayerTraitsData, StatGroup } from "./types";

type Mode = "total" | "per90";

function Toggle({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <div
      role="group"
      aria-label="统计口径"
      className="flex shrink-0 items-center rounded-[7px] p-0.5"
      style={{ background: "var(--fm-hover)" }}
    >
      <button
        type="button"
        data-p8="toggle-total"
        aria-pressed={mode === "total"}
        onClick={() => onChange("total")}
        className={`${FOCUS} rounded-[5px] px-2.5 py-1 fs-14 font-semibold transition-colors`}
        style={segStyle(mode === "total")}
      >
        总计
      </button>
      <button
        type="button"
        data-p8="toggle-per90"
        aria-pressed={mode === "per90"}
        onClick={() => onChange("per90")}
        className={`${FOCUS} rounded-[5px] px-2.5 py-1 fs-14 font-semibold transition-colors`}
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
        <div data-p8="stats-empty" className="px-4 py-10 text-center">
          <p className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
            本赛季暂无深度数据
          </p>
          <Link
            href={`/players/${playerId}/overview`}
            className={`mt-2 inline-block fs-14 font-semibold transition-opacity hover:opacity-70 ${FOCUS}`}
            style={{ color: "var(--color-brand)" }}
          >
            ← 返回概览
          </Link>
        </div>
      </div>
    );
  }

  const ctx = [season, zhLeague(league ?? "")].filter(Boolean).join(" · ");

  return (
    <div data-p8="stats">
      <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-3">
        <div className="min-w-0">
          <p className="truncate fs-14 font-semibold" style={{ color: "var(--fm-ink-4)" }}>
            {ctx || "深度数据"}
          </p>
          <p className="mt-0.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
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
            <SectionTitle>{groupLabel(g)}</SectionTitle>
            <div className="pb-1">
              {items.map((item, i) => {
                const rawPct =
                  mode === "total" ? item.percentileRank : item.percentileRankPer90;
                const pct = clampPct(rawPct);
                const dim = pct < 25;
                return (
                  <div key={`${item.localizedTitleId ?? item.title ?? i}`} data-p8="stat-bar" className="px-4 py-[5px]">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                        {statLabelShort(item)}
                      </span>
                      <span className="shrink-0 fs-14 font-semibold tabular-nums">
                        {statValueText(item, mode)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <span
                        className="relative block h-[4px] min-w-0 flex-1 overflow-hidden rounded-full"
                        style={{ background: "var(--fm-line-soft)" }}
                      >
                        <span
                          className="absolute inset-y-0 left-0 rounded-full"
                          style={{
                            width: `${pct}%`,
                            background: "var(--color-brand)",
                            opacity: dim ? 0.4 : 1,
                          }}
                        />
                      </span>
                      <span
                        data-p8-pct
                        className="w-[22px] shrink-0 text-right fs-14 tabular-nums"
                        style={{ color: "var(--fm-ink-4)" }}
                      >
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
