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
    <div className="b2-faq-grid">
      {[groups.slice(0, 2), groups.slice(2)].map((col, ci) => (
        <div key={ci} className="b2-faq-col">
          {col.map((g, gi) => (
            <section
              key={g.title}
              aria-labelledby={`${baseId}-g${ci}-${gi}`}
              className="overflow-hidden rounded-md border"
              style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
            >
              <SectionTitle>
                <h2 id={`${baseId}-g${ci}-${gi}`}>{g.title}</h2>
              </SectionTitle>
              <Stack>
                {g.items.map((item, ii) => {
                  const key = `${g.title}/${item.q}`;
                  const isOpen = open === key;
                  const panelId = `${baseId}-faq-${ci}-${gi}-${ii}`;
                  return (
                    <div key={item.q}>
                      <button
                        type="button"
                        data-faq="question"
                        aria-expanded={isOpen}
                        aria-controls={isOpen ? panelId : undefined}
                        onClick={() => setOpen(isOpen ? null : key)}
                        className="hv-line fm-focus-inset flex min-h-row w-full items-center gap-2 px-6 py-2 text-left"
                      >
                        <span data-zoom-inner className="flex min-w-0 flex-1 items-start gap-2">
                          <span className="min-w-0 flex-1 fs-14 font-semibold" style={{ color: "var(--fm-ink)" }}>
                            {item.q}
                          </span>
                          <Chevron open={isOpen} />
                        </span>
                      </button>
                      {isOpen ? (
                        <p id={panelId} className="t-body whitespace-pre-line px-6 pb-3" style={{ color: "var(--fm-ink-2)" }}>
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