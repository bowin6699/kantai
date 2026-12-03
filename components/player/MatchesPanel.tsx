"use client";

import { useState } from "react";
import { RecentRow } from "./RecentRow";
import { zhLeague } from "@/lib/zhNames";
import { FOCUS, SectionTitle } from "./ui";
import type { RecentMatch } from "@/components/team/types";

type Chip = { id: number | "all"; name: string; count: number };

function leagueChips(matches: RecentMatch[]): Chip[] {
  const map = new Map<number, Chip>();
  for (const m of matches) {
    if (typeof m.leagueId !== "number") continue;
    const c = map.get(m.leagueId) ?? {
      id: m.leagueId,
      name: zhLeague(m.leagueName ?? "") || "赛事",
      count: 0,
    };
    c.count += 1;
    map.set(m.leagueId, c);
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

export function MatchesPanel({ matches }: { matches: RecentMatch[] }) {
  const [league, setLeague] = useState<number | "all">("all");
  const [expanded, setExpanded] = useState(false);

  if (matches.length === 0) {
    return (
      <div
        data-p8="matches"
        className="px-4 py-10 text-center fs-14"
        style={{ color: "var(--fm-ink-4)" }}
      >
        暂无比赛记录
      </div>
    );
  }

  const chips = leagueChips(matches);
  const filtered = league === "all" ? matches : matches.filter((m) => m.leagueId === league);
  // 任何视图都先给 8 行 + 展开按钮；筛选后超过 8 场同样需要展开
  const shown = expanded ? filtered : filtered.slice(0, 8);
  const canExpand = !expanded && filtered.length > 8;

  const pick = (id: number | "all") => {
    setLeague(id);
    setExpanded(false);
  };

  return (
    <div data-p8="matches">
      <SectionTitle
        right={
          <span
            data-p8="match-count"
            className="shrink-0 fs-14 tabular-nums"
            style={{ color: "var(--fm-ink-4)" }}
          >
            {shown.length} 场
          </span>
        }
      >
        比赛记录
      </SectionTitle>

      <div
        data-p8="league-filter"
        role="group"
        aria-label="赛事筛选"
        className="fm-no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-2"
      >
        <button
          type="button"
          data-p8-item
          aria-pressed={league === "all"}
          onClick={() => pick("all")}
          className={`${FOCUS} shrink-0 rounded-full px-2.5 py-[3px] fs-14 font-semibold transition-colors`}
          style={{
            background: league === "all" ? "var(--fm-ink)" : "var(--fm-hover)",
            color: league === "all" ? "var(--fm-card)" : "var(--fm-ink-2)",
          }}
        >
          全部 {matches.length}
        </button>
        {chips.map((c) => {
          const on = league === c.id;
          return (
            <button
              key={c.id}
              type="button"
              data-p8-item
              aria-pressed={on}
              onClick={() => pick(c.id)}
              className={`${FOCUS} shrink-0 rounded-full px-2.5 py-[3px] fs-14 font-semibold transition-colors`}
              style={{
                background: on ? "var(--fm-ink)" : "var(--fm-hover)",
                color: on ? "var(--fm-card)" : "var(--fm-ink-2)",
              }}
            >
              {c.name} {c.count}
            </button>
          );
        })}
      </div>

      {shown.length === 0 ? (
        <p className="px-4 py-10 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
          该赛事暂无出场记录
        </p>
      ) : (
        <div className="pb-1">
          {shown.map((m, i) => (
            <RecentRow key={m.id ?? i} m={m} potm p8="match-row" />
          ))}
        </div>
      )}

      {canExpand ? (
        <div className="px-4 py-2.5">
          <button
            type="button"
            data-p8="expand"
            onClick={() => setExpanded(true)}
            className={`${FOCUS} w-full rounded-[7px] py-2 fs-14 font-semibold transition-opacity hover:opacity-70`}
            style={{ background: "var(--fm-hover)", color: "var(--color-brand)" }}
          >
            显示全部 {filtered.length} 场
          </button>
        </div>
      ) : null}
    </div>
  );
}
