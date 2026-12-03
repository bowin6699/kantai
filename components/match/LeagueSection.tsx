"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FmLeagueGroup } from "@/lib/fotmob";
import { LeagueLogo } from "@/components/ui/LeagueLogo";
import { MatchRow } from "./MatchRow";
import { stageSummary } from "./stageLabel";
import { useI18n } from "@/lib/i18n";
import { zhLeague } from "@/lib/zhNames";
import { zhCcode } from "@/lib/zhCountries";

/**
 * `match.tournamentStage` 的中文化与去重逻辑统一放在 `./stageLabel`，
 * 那里有完整的格式说明（**`1/8` 是八分之一决赛，不是比分**）。
 */

export function LeagueSection({
  league,
  defaultOpen = true,
  index = 0,
  tvById,
  listDate,
  foldSeq,
  foldOpen,
  onOpenChange,
}: {
  league: FmLeagueGroup;
  defaultOpen?: boolean;
  index?: number;
  /** 比赛 id → 转播频道中文名（首页勾选「电视播出」时传入） */
  tvById?: Map<number, string[]>;
  /** 首页正在浏览的日期（yyyyMMdd）：跨日未开赛场次用双行时间（Round 38） */
  listDate?: string;
  /** 「全部展开 / 全部收起」信号：仅 seq 严格递增时生效 */
  foldSeq?: number;
  foldOpen?: boolean;
  /** 用户手动点单个联赛折叠后回传，供首页统计「已折叠组数」 */
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  // Round 38：全局展开/收起信号。ref 记录已处理的 seq——
  // 首次挂载不误用旧信号，30s 静默轮询重渲染也不会把用户手动折叠的组弹开。
  const handledFoldSeq = useRef(foldSeq ?? 0);
  useEffect(() => {
    if (foldSeq === undefined || foldOpen === undefined) return;
    if (foldSeq <= handledFoldSeq.current) return;
    handledFoldSeq.current = foldSeq;
    setOpen(foldOpen);
  }, [foldSeq, foldOpen]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    onOpenChange?.(next);
  };
  const { lang } = useI18n();
  // 阶段中文化 + 剥掉联赛名里重复的阶段（如 `… Europa Cup - 8th Finals`）
  const { name: leagueName, stages, rawStages } = stageSummary(
    league.name,
    league.matches ?? [],
  );

  return (
    <section
      className="fm-rise"
      style={{ animationDelay: `${Math.min(index * 22, 260)}ms` }}
    >
      {/* 联赛分组用「一条浅底带 + 细线」分隔，不再套一层卡片：
          嵌套卡片会让长列表出现一块块彼此独立的灰底方块。 */}
      <div
        className="fm-grouphead sticky top-[56px] z-20 flex items-center gap-2 px-3"
        style={{ height: 40 }}
      >
        <Link
          href={
            (league.primaryId ?? league.id) > 0
              ? `/leagues/${league.primaryId ?? league.id}/overview`
              : "#"
          }
          aria-disabled={(league.primaryId ?? league.id) <= 0}
          onClick={(e) => {
            if ((league.primaryId ?? league.id) <= 0) e.preventDefault();
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 transition-opacity hover:opacity-75"
        >
          <LeagueLogo
            id={league.id}
            name={zhLeague(leagueName, lang, league.ccode)}
            size={19}
            className="h-[19px] w-[19px] shrink-0 object-contain"
          />
          <span
            className="truncate t-title"
            style={{ color: "var(--fm-ink-4)", fontWeight: 500 }}
          >
            {league.ccode ? (
              <>
                <span className="t-label mr-1.5 align-[1px]">
                  {zhCcode(league.ccode, lang)}
                </span>
              </>
            ) : null}
            {zhLeague(leagueName, lang, league.ccode)}
            {stages.length > 0 ? (
              <span
                data-p9="league-stage"
                className="ml-1.5 fs-14 font-normal"
                style={{ color: "var(--fm-ink-4)" }}
              >
                {" "}
                {(lang === "en" ? rawStages : stages).join(" / ")}
              </span>
            ) : null}
          </span>
        </Link>
        <span className="t-label t-num hidden lg:block">
          {league.matches.length} 场
        </span>
        <button
          onClick={toggle}
          aria-label={open ? "collapse" : "expand"}
          className="rounded-md p-1 transition-transform hover:bg-[var(--fm-hover)]"
          style={{
            color: "var(--fm-ink-4)",
            transform: open ? "rotate(0deg)" : "rotate(-90deg)",
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>

      {open && (
        <div>
          {league.matches.map((m, i) => (
            <MatchRow
              key={m.id}
              match={m}
              tv={tvById?.get(m.id)}
              rowIndex={i}
              listDate={listDate}
            />
          ))}
        </div>
      )}
    </section>
  );
}
