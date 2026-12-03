"use client";

import { useState } from "react";
import { FOCUS, SectionTitle, Stack } from "@/components/player/ui";

export interface FaqItem {
  q: string;
  a: string;
}

export interface FaqGroup {
  title: string;
  items: FaqItem[];
}

/**
 * 帮助中心手风琴。
 *
 * 分组用 `SectionTitle` + `Stack`（与全站其他模块一致），每条问题一行
 * 可展开。同时只开一条：手机上展开多条会把后面的问题推出屏幕。
 */
export function FaqAccordion({ groups }: { groups: FaqGroup[] }) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <section
          key={g.title}
          className="overflow-hidden rounded-[10px] border"
          style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
        >
          <SectionTitle>{g.title}</SectionTitle>
          <Stack>
            {g.items.map((item) => {
              const key = `${g.title}/${item.q}`;
              const isOpen = open === key;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    data-faq="question"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : key)}
                    className={`${FOCUS} hv-line flex w-full items-start gap-2 px-6 py-2.5 text-left`}
                  >
                    {/* 悬停只缩放内层（全站 .hv-line 模式）：外层按钮保持原尺寸，
                        左右各留 24px 安全内边距，首个汉字不会贴到 overflow-hidden 的裁切边。 */}
                    <span
                      data-zoom-inner
                      className="flex min-w-0 flex-1 items-start gap-2"
                    >
                      <span
                        className="min-w-0 flex-1 fs-14 font-semibold"
                        style={{ color: "var(--fm-ink)" }}
                      >
                        {item.q}
                      </span>
                      <Chevron open={isOpen} />
                    </span>
                  </button>
                  {isOpen ? (
                    <p
                      className="whitespace-pre-line px-6 pb-3 fs-14 leading-[1.65]"
                      style={{ color: "var(--fm-ink-2)" }}
                    >
                      {item.a}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </Stack>
        </section>
      ))}
    </div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-[3px] shrink-0 transition-transform"
      style={{
        color: "var(--fm-ink-4)",
        transform: open ? "rotate(180deg)" : "none",
      }}
      aria-hidden
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}