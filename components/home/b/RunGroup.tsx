"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FmLeagueGroup, FmMatch } from "@/lib/fotmob";
import { MatchRow } from "@/components/match/MatchRow";
import { stageSummary } from "@/components/match/stageLabel";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhCcode } from "@/lib/zhCountries";
import { isLive } from "@/lib/format";

/** 每组默认只铺 4 行，其余收进「再显示 N 场」（原型 .grp-more） */
const VISIBLE = 4;

/** 直播场次排最前，其余按开赛时间升序（稳定排序，同时间保持接口顺序） */
function runOrder(matches: FmMatch[]): FmMatch[] {
  return matches
    .map((m, i) => ({ m, i }))
    .sort((a, b) => {
      const la = isLive(a.m.status) ? 0 : 1;
      const lb = isLive(b.m.status) ? 0 : 1;
      if (la !== lb) return la - lb;
      const ta = a.m.timeTS ?? 0;
      const tb = b.m.timeTS ?? 0;
      if (ta !== tb) return ta - tb;
      return a.i - b.i;
    })
    .map((x) => x.m);
}

/**
 * RUN · 赛程分组 —— 一个联赛一组：组号、场次/直播计数、可折叠、前 4 行 + 展开。
 *
 * 复用 <MatchRow>（不可改）承载真实行内容（比分盒 / 状态 chip / 直播分钟 / 转播频道 / 进球闪），
 * 只在行右侧补一个 44px 收藏星列（[aria-pressed]）。注意 MatchRow 自身没有收藏按钮，
 * 首页的收藏模型是「球队 / 联赛」（lib/favourites 只认 team|league），所以星球 = 收藏该场主队，
 * 收藏后「收藏」筛选能筛到它（onlyFav 本来就是按主客队命中）。
 */
export function RunGroup({
  league,
  index,
  lang,
  listDate,
  defaultOpen,
  foldSeq,
  foldOpen,
  onOpenChange,
  tvById,
  isFavTeam,
  onToggleTeam,
}: {
  league: FmLeagueGroup;
  index: number;
  lang: string;
  listDate: string;
  defaultOpen: boolean;
  foldSeq?: number;
  foldOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  tvById?: Map<number, string[]>;
  isFavTeam: (id: number) => boolean;
  onToggleTeam: (id: number, name: string) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const handledFoldSeq = useRef(foldSeq ?? 0);
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();

  // 批量「全部展开 / 全部收起」：seq 递增才算一次新信号（与 LeagueSection 同一套约定）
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

  const { name, stages } = stageSummary(league.name, league.matches);
  const title = zhLeague(name, lang, league.ccode);
  const ccode = lang === "zh" ? zhCcode(league.ccode, lang) : "";
  const rows = runOrder(league.matches);
  const liveN = rows.filter((m) => isLive(m.status)).length;
  const hidden = rows.length - VISIBLE;
  const shown = expanded ? rows : rows.slice(0, VISIBLE);

  return (
    <section className="min-w-0 border-b border-line last:border-b-0" data-run-group={title}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex w-full min-h-11 items-center gap-2.5 bg-[var(--b-surface-2)] px-3 text-left transition-colors hover:bg-hover"
      >
        <span className="w-4 shrink-0 fs-10 font-extrabold tabular-nums text-[var(--b-accent)]">
          {String(index + 1).padStart(2, "0")}
        </span>
        <span className="min-w-0 flex-1 truncate fs-14 font-bold text-[var(--b-text)]">
          {title}
          {stages.length > 0 ? (
            <span className="ml-1.5 fs-10 font-semibold text-[var(--b-text-3)]">
              {stages.join(" · ")}
            </span>
          ) : null}
          {ccode ? (
            <span className="ml-1.5 fs-10 font-semibold text-[var(--b-text-4)]">{ccode}</span>
          ) : null}
        </span>
        <span className="shrink-0 fs-10 font-bold tabular-nums text-[var(--b-text-3)]">
          {rows.length} 场
          {liveN > 0 ? (
            <span className="ml-1 text-[var(--b-live)]">· 直播 {liveN}</span>
          ) : null}
        </span>
        <span
          aria-hidden
          className={`size-1.5 shrink-0 rotate-45 border-r-[1.5px] border-b-[1.5px] border-current text-[var(--b-text-3)] transition-transform ${
            open ? "-translate-y-0.5 rotate-[225deg]" : "translate-y-0"
          }`}
        />
      </button>

      {open ? (
        <div id={bodyId} className="fm-fade">
          {shown.map((m) => (
            <div key={m.id} className="flex min-w-0 items-stretch">
              <div className="min-w-0 flex-1">
                <MatchRow match={m} tv={tvById?.get(m.id)} listDate={listDate} />
              </div>
              <button
                type="button"
                aria-pressed={isFavTeam(m.home.id)}
                aria-label={
                  isFavTeam(m.home.id)
                    ? `取消收藏 ${zhTeam(m.home.name, lang)}`
                    : `收藏 ${zhTeam(m.home.name, lang)}`
                }
                title={
                  isFavTeam(m.home.id)
                    ? `取消收藏 ${zhTeam(m.home.name, lang)}`
                    : `收藏 ${zhTeam(m.home.name, lang)}`
                }
                onClick={() => onToggleTeam(m.home.id, m.home.name)}
                className={`grid w-11 shrink-0 place-items-center border-b border-line-soft transition-colors ${
                  isFavTeam(m.home.id)
                    ? "text-gold-ink"
                    : "text-[var(--b-text-4)] hover:text-[var(--b-text-2)]"
                }`}
              >
                <span aria-hidden className="fs-14 leading-none">
                  {isFavTeam(m.home.id) ? "★" : "☆"}
                </span>
              </button>
            </div>
          ))}
          {hidden > 0 || expanded ? (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex w-full min-h-9 items-center justify-center gap-1 border-t border-line-soft fs-12 font-bold text-[var(--b-accent)] transition-colors hover:bg-hover"
            >
              {expanded ? (lang === "zh" ? "收起" : "Show less") : lang === "zh" ? `再显示 ${hidden} 场` : `Show ${hidden} more`}
              <span aria-hidden className={`transition-transform ${expanded ? "rotate-180" : ""}`}>
                ↓
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
