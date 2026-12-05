"use client";

import { shiftDate } from "@/lib/fotmob";
import { DateStrip } from "@/components/match/DateStrip";
import { CalendarDays } from "lucide-react";
import { Tile } from "./ui";

/**
 * SEL · 比赛日 —— 首页日期导航。
 *
 * 日期格本体沿用 <DateStrip>（components/match/DateStrip.tsx，本次不可改）：
 * 它是 round45 门禁逐条钉死的组件（`.fm-no-scrollbar` 容器 / 10 格 / 每格两个 span /
 * `[data-active="true"]` / 今天-昨天-明天 标签 / `aria-label="previous day|next day"` 单日步进），
 * 换掉它等于改门禁。B 控制台的观感靠**外框**补齐：瓦片头 + 前/后周跳转 + 单日箭头（DateStrip 自带）+ 日期回显。
 */
export function DateBar({
  date,
  onDate,
  lang,
  todayText,
  countText,
  liveCount,
  hasLive,
  hasFavs,
  onlyFav,
  onToggleFav,
}: {
  date: string;
  onDate: (d: string) => void;
  lang: string;
  /** 「M月D日 星期X」回显 */
  todayText: string;
  /** 「共 N 场」/「共 N 场 · 全部 M 场」 */
  countText: string;
  liveCount: number;
  hasLive: boolean;
  hasFavs: boolean;
  onlyFav: boolean;
  onToggleFav: () => void;
}) {
  const weekArrow = (dir: -1 | 1) => (
    <button
      type="button"
      onClick={() => onDate(shiftDate(date, dir * 7))}
      aria-label={dir < 0 ? "前一周" : "后一周"}
      className="fm-hit grid size-7 place-items-center rounded-[3px] text-[var(--b-text-3)] transition-colors hover:bg-hover hover:text-[var(--b-text)]"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
        <path d={dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
      </svg>
    </button>
  );

  return (
    <Tile
      src="SEL"
      title={lang === "zh" ? "比赛日" : "Match day"}
      meta={
        <span className={hasLive ? "text-[var(--b-live)]" : undefined}>
          {hasLive ? `LIVE ${liveCount}` : countText}
        </span>
      }
      action={
        <span className="flex items-center gap-1">
          {weekArrow(-1)}
          {weekArrow(1)}
        </span>
      }
      bodyClassName="px-1"
    >
      <DateStrip date={date} onDate={onDate} />

      {/* 日期回显 + 场次计数必须是**同一段行内文本**：「12月6日星期六 · 共 38 场」。
          Round 45 门禁用 /(\d{1,2})月(\d{1,2})日[^\n]{0,20}?共\s*(\d+)\s*场/ 抓标题，
          拆成两个 flex 子元素会被 innerText 换行切断，所以这里保持单行内联。 */}
      <div className="flex items-center justify-between gap-2 border-t border-line-soft px-3 pb-2 pt-1 fs-12 font-medium text-[var(--b-text-3)]">
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate">
            {todayText} ·{" "}
            <span data-match-count="" className="tabular-nums">
              {countText}
            </span>
          </span>
          <label
            title={lang === "zh" ? "选择日期" : "Pick a date"}
            className="relative inline-grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-[var(--b-text-3)] transition-colors hover:bg-hover has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[color:var(--fm-focus)]"
          >
            <CalendarDays size={14} aria-hidden />
            <input
              type="date"
              data-date-picker=""
              aria-label={lang === "zh" ? "选择日期" : "Pick a date"}
              value={`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`}
              onChange={(e) => {
                const v = e.target.value;
                if (v) onDate(v.replaceAll("-", ""));
              }}
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  /* 非用户手势或跨域 iframe 下会抛错，忽略即可 */
                }
              }}
              className="absolute top-1/2 left-1/2 size-hit -translate-x-1/2 -translate-y-1/2 cursor-pointer opacity-0"
            />
          </label>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {hasFavs ? (
            <button
              type="button"
              aria-pressed={onlyFav}
              onClick={onToggleFav}
              className={`fm-hit inline-flex h-6 items-center rounded-full px-2 fs-12 font-bold transition-colors ${
                onlyFav
                  ? "bg-[var(--b-accent-fill)] text-[var(--b-on-accent)]"
                  : "bg-hover text-[var(--b-text-3)]"
              }`}
            >
              <span aria-hidden className="mr-1">
                ★
              </span>
              {lang === "zh" ? "只看关注" : "Following"}
            </button>
          ) : null}
          {hasLive ? (
            <span className="flex items-center gap-1 font-bold text-[var(--b-live)]">
              <span aria-hidden className="fm-pulse inline-block size-1.5 rounded-full bg-[var(--b-live)]" />
              LIVE
            </span>
          ) : null}
        </span>
      </div>
    </Tile>
  );
}
