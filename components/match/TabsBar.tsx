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
    const el = wrap.current?.querySelector<HTMLElement>(`[data-key="${active}"]`);
    if (el) setInd({ left: el.offsetLeft, width: el.offsetWidth });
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
          className="fm-no-scrollbar mx-auto flex max-w-[1000px] overflow-x-auto px-1 lg:overflow-x-visible lg:px-0"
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
                className="t-tab shrink-0 whitespace-nowrap px-2.5 py-3 transition-colors hover:text-[var(--color-brand)] max-[360px]:px-2 lg:px-4"
                style={{ color: on ? "var(--color-brand)" : "var(--fm-ink-3)" }}
              >
                {t(tb.labelKey)}
              </Link>
            );
          })}
        </div>
        {/* 手机上 6 个 tab 放不下时可横向滚动，右缘渐隐提示「还有」 */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-8 md:hidden"
          style={{ background: "linear-gradient(to left, var(--fm-card), transparent)" }}
        />
        <span
          className="fm-underline absolute bottom-0 h-[2.5px] rounded-full"
          style={{
            background: "var(--of-grad)",
            left: ind.left,
            width: ind.width,
          }}
        />
      </div>
    </div>
  );
}
