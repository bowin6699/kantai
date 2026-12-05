"use client";

import { useEffect, useMemo, useRef } from "react";
import { shiftDate, ymd } from "@/lib/fotmob";
import { weekdayShort } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { computeDateStripWindow } from "./dateStripWindow";

/** 只取月份标签（中文「11月」/ 英文「Nov」），不带日号。 */
function monthLabel(d: Date, lang: string): string {
  if (lang === "zh") return `${d.getMonth() + 1}月`;
  return d.toLocaleDateString("en-GB", { month: "short" });
}

export function DateStrip({
  date,
  onDate,
}: {
  date: string;
  onDate: (d: string) => void;
}) {
  const { lang, t } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const today = ymd(new Date());

  // Round 45：窗口从「永远锚定今天」改为「跟随选中日期动态平移」。
  // 选中日期仍在默认窗口内时与旧版完全一致；超出后窗口整体平移，保证选中格子始终可见。
  // 纯函数、无额外状态，连续快速点击不会漂移（规则见 ./dateStripWindow.ts）。
  const days = useMemo(
    () => computeDateStripWindow(today, date),
    [today, date],
  );

  useEffect(() => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>('[data-active="true"]');
    if (!box || !el) return;
    // 统一用 scrollTo 计算居中位置：不用 scrollIntoView，避免连带把整个页面纵向滚动
    // （scrollIntoView 的 block:"nearest" 在吸顶/页内滚动容器里会导致整页跳动）。
    const target = Math.max(
      0,
      el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2,
    );
    // 系统开了「减少动态效果」时直接跳到位（HIG L1）
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left: target, behavior: reduce ? "auto" : "smooth" });
  }, [date]);

  const shift = (n: number) => onDate(shiftDate(date, n));

  return (
    <div className="relative">
      <div
        className="pointer-events-none absolute inset-y-0 left-0 z-10 hidden w-6 md:block"
        style={{
          background:
            "linear-gradient(90deg, var(--fm-card) 70%, transparent)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-y-0 right-0 z-10 hidden w-6 md:block"
        style={{
          background:
            "linear-gradient(270deg, var(--fm-card) 70%, transparent)",
        }}
      />

      {/* 箭头：视觉 40×40，fm-hit 把命中区补到 44×44（平板触屏）；放在滚动容器之外（绝对定位在卡片左右内边距上），
          悬停只会放大/变色，不改变 position/尺寸，因此不会推动任何布局。
          发丝线描边让白色圆钮在白色渐隐层 / 暗色底上都有轮廓（阴影在暗色里看不见）。 */}
      <div className="pointer-events-none absolute inset-y-0 left-0 z-20 hidden w-10 items-center justify-center md:flex">
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label={lang === "zh" ? "前一天" : "Previous day"}
          className="fm-hit pointer-events-auto grid size-10 place-items-center rounded-full border border-line-soft bg-card text-ink-3 shadow-elev-1"
        >
          <Chevron dir="left" />
        </button>
      </div>
      <div className="pointer-events-none absolute inset-y-0 right-0 z-20 hidden w-10 items-center justify-center md:flex">
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label={lang === "zh" ? "后一天" : "Next day"}
          className="fm-hit pointer-events-auto grid size-10 place-items-center rounded-full border border-line-soft bg-card text-ink-3 shadow-elev-1"
        >
          <Chevron dir="right" />
        </button>
      </div>

      <div
        ref={scroller}
        className="fm-no-scrollbar flex snap-x snap-mandatory scroll-px-2 gap-1 overflow-x-auto overflow-y-hidden px-2 py-2 md:px-11"
      >
        {days.map((d) => {
          const dt = new Date(
            Number(d.slice(0, 4)),
            Number(d.slice(4, 6)) - 1,
            Number(d.slice(6, 8)),
          );
          const on = d === date;
          const isToday = d === today;
          const label = isToday
            ? t("today")
            : d === shiftDate(today, -1)
              ? t("yesterday")
              : d === shiftDate(today, 1)
                ? t("tomorrow")
                : weekdayShort(dt, lang);

          return (
            // 选中格：主蓝实底 + on-accent 实色字（不加透明度：白字 92%/85% 在主蓝上只有 3.95/4.33）。
            // 未选中：星期 ink-3、月份 ink-4（不再用 ink-2 叠透明度，那样月份只有 3.12）。
            // py-1 + gap-1 与原 py-1.5 + gap-0.5 总高相同（4px 网格），格子尺寸不变。
            <button
              key={d}
              type="button"
              data-active={on}
              aria-pressed={on}
              aria-current={isToday ? "date" : undefined}
              onClick={() => onDate(d)}
              className={`flex shrink-0 basis-[calc((100%-1.5rem)/7)] snap-center flex-col items-center gap-1 rounded-md px-1 py-1 transition-colors md:basis-auto md:min-w-0 md:flex-1 ${
                on
                  ? "bg-brand text-[var(--fm-on-accent)]"
                  : "text-ink-2"
              }`}
            >
              <span className={`fs-14 font-semibold ${on ? "" : "text-ink-3"}`}>
                {label}
              </span>
              <span className="fs-20 font-semibold tabular-nums">
                {dt.getDate()}
              </span>
              <span className={`fs-14 font-medium ${on ? "" : "text-ink-4"}`}>
                {/* 这一行只显示**月份**：上面的大数字已经是「日」。
                    原来是 `monthDay().replace(/\d+日?/,"")`，对 `11月11日`
                    只会删掉开头的数字，留下 `月11日`，渲染成「11 / 月11日」。
                    改成直接取月份，避免与上方日号重复。 */}
                {monthLabel(dt, lang)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={dir === "left" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}
