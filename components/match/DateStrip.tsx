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
    box.scrollTo({ left: target, behavior: "smooth" });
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

      {/* 箭头：固定 40×40 的点击区，放在滚动容器之外（绝对定位在卡片左右内边距上），
          悬停只会放大/变色，不改变 position/尺寸，因此不会推动任何布局。 */}
      <div className="pointer-events-none absolute inset-y-0 left-0 z-20 hidden w-10 items-center justify-center md:flex">
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label="previous day"
          className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full"
          style={{ background: "var(--fm-card)", color: "var(--fm-ink-3)", boxShadow: "0 1px 4px rgba(16,24,40,.10)" }}
        >
          <Chevron dir="left" />
        </button>
      </div>
      <div className="pointer-events-none absolute inset-y-0 right-0 z-20 hidden w-10 items-center justify-center md:flex">
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label="next day"
          className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full"
          style={{ background: "var(--fm-card)", color: "var(--fm-ink-3)", boxShadow: "0 1px 4px rgba(16,24,40,.10)" }}
        >
          <Chevron dir="right" />
        </button>
      </div>

      <div
        ref={scroller}
        className="fm-no-scrollbar flex gap-1 overflow-x-auto overflow-y-hidden px-2 py-2 md:px-11"
        style={{ scrollSnapType: "x mandatory", scrollPaddingInline: 8 }}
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
            <button
              key={d}
              data-active={on}
              onClick={() => onDate(d)}
              className="flex shrink-0 basis-[calc((100%-1.5rem)/7)] flex-col items-center gap-0.5 rounded-[10px] px-1 py-1.5 transition-all md:basis-auto md:min-w-0 md:flex-1"
              style={{
                scrollSnapAlign: "center",
                background: on ? "var(--color-brand)" : "transparent",
                color: on ? "var(--fm-on-accent)" : "var(--fm-ink-2)",
              }}
            >
              <span
                className="fs-14 font-semibold"
                style={{ opacity: on ? 0.92 : 0.72 }}
              >
                {label}
              </span>
              <span className="fs-20 font-semibold tabular-nums leading-tight">
                {dt.getDate()}
              </span>
              <span
                className="fs-14 font-medium"
                style={{ opacity: on ? 0.85 : 0.55 }}
              >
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
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={dir === "left" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}
