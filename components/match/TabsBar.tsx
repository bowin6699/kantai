"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";

export interface TabItem {
  key: string;
  labelKey: string;
  href: string;
}

export function TabsBar({
  tabs,
  active,
  stickyTop = 56,
}: {
  tabs: TabItem[];
  active: string;
  stickyTop?: number;
}) {
  const { t } = useI18n();
  const wrap = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState({ left: 0, width: 0 });

  useEffect(() => {
    const scroller = wrap.current;
    if (!scroller) return;
    // 下划线放在滚动容器内部（容器是 offsetParent），横向滚动时跟着 tab 一起走（HIG M9）
    const measure = () => {
      const el = scroller.querySelector<HTMLElement>(`[data-key="${active}"]`);
      if (!el) return;
      const left = el.offsetLeft;
      const width = el.offsetWidth;
      setInd((prev) => (prev.left === left && prev.width === width ? prev : { left, width }));
    };
    measure();
    // 字体加载完成、断点切换（px-3 → lg:px-4）都会改变 tab 宽度，尺寸一变就重新量
    const ro = new ResizeObserver(measure);
    scroller.querySelectorAll<HTMLElement>("[data-key]").forEach((tab) => ro.observe(tab));
    return () => ro.disconnect();
  }, [active, tabs.length]);

  return (
    <div
      className="fm-glass-bar sticky z-30 border-b"
      style={{
        top: stickyTop,
        borderColor: "var(--fm-line)",
      }}
    >
      <div className="relative mx-auto max-w-[1000px]">
        <div
          ref={wrap}
          className="fm-no-scrollbar relative mx-auto flex max-w-[1000px] overflow-x-auto px-1 lg:overflow-x-visible lg:px-0"
        >
          {tabs.map((tb) => {
            const on = tb.key === active;
            return (
              <Link
                key={tb.key}
                href={tb.href}
                prefetch={false}
                data-key={tb.key}
                data-tab=""
                data-active={on ? "true" : undefined}
                aria-current={on ? "page" : undefined}
                className={`t-tab fm-focus-inset flex min-h-hit shrink-0 items-center whitespace-nowrap px-3 py-3 transition-colors max-[360px]:px-2 lg:px-4 ${
                  on ? "text-brand-text" : "text-ink-3 hover:text-brand-text"
                }`}
              >
                {t(tb.labelKey)}
              </Link>
            );
          })}
          <span
            aria-hidden
            className="fm-underline pointer-events-none absolute bottom-0 h-0.5 rounded-full"
            style={{
              background: "var(--of-grad)",
              left: ind.left,
              width: ind.width,
            }}
          />
        </div>
        {/* 手机上 6 个 tab 放不下时可横向滚动，右缘渐隐提示「还有」 */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-8 md:hidden"
          style={{ background: "linear-gradient(to left, var(--fm-card), transparent)" }}
        />
      </div>
    </div>
  );
}
