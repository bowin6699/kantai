"use client";

import { useId, useState } from "react";
import { SectionTitle, Stack } from "@/components/player/ui";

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
  const baseId = useId();

  return (
    <div className="space-y-3">
      {groups.map((g, gi) => (
        <section
          key={g.title}
          aria-labelledby={`${baseId}-g${gi}`}
          className="overflow-hidden rounded-md border"
          style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
        >
          {/* 分组名用 h2（页面 h1 在 app/faq/page.tsx）；preflight 让 h2 继承字号字重，外观不变 */}
          <SectionTitle>
            <h2 id={`${baseId}-g${gi}`}>{g.title}</h2>
          </SectionTitle>
          <Stack>
            {g.items.map((item, ii) => {
              const key = `${g.title}/${item.q}`;
              const isOpen = open === key;
              const panelId = `${baseId}-faq-${gi}-${ii}`;
              return (
                <div key={item.q}>
                  {/* 焦点环收进内侧：外层 section 是 overflow-hidden，外偏移的环会被裁掉 */}
                  <button
                    type="button"
                    data-faq="question"
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? panelId : undefined}
                    onClick={() => setOpen(isOpen ? null : key)}
                    className="hv-line fm-focus-inset flex min-h-row w-full items-center gap-2 px-6 py-2 text-left"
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
                      id={panelId}
                      className="t-body whitespace-pre-line px-6 pb-3"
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
      className="mt-1 shrink-0 transition-transform motion-reduce:transition-none"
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