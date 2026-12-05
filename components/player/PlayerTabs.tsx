import Link from "next/link";

const TABS = [
  { key: "overview", label: "概览" },
  { key: "stats", label: "数据" },
  { key: "matches", label: "比赛" },
  { key: "career", label: "生涯" },
] as const;

/**
 * 球员页 tab 栏。
 *
 * 必须放在卡片外：`overflow-hidden` 的祖先会让 `position: sticky` 失效，
 * 所以页面结构是「hero 卡片 → tab 栏 → 内容卡片」三段。
 */
export function PlayerTabs({
  playerId,
  active,
}: {
  playerId: string | number;
  active: string;
}) {
  const idx = Math.max(
    0,
    TABS.findIndex((t) => t.key === active),
  );

  return (
    <div
      data-p8="tabs"
      className="sticky top-14 z-30 border-b md:border-x"
      style={{
        // 全局导航会随页面滚走，这里固定吸顶即可（门禁 B2 亦按 top≈0 校验）
        background: "var(--fm-card)",
        borderColor: "var(--fm-line)",
      }}
    >
      <div className="relative mx-auto flex max-w-130">
        {TABS.map((t) => {
          const on = t.key === active;
          return (
            <Link
              key={t.key}
              href={`/players/${playerId}/${t.key}`}
              data-p8-key={t.key}
              data-tab=""
              data-active={on ? "true" : undefined}
              aria-current={on ? "page" : undefined}
              className="t-tab flex min-h-row flex-1 items-center justify-center text-center transition-colors"
              style={{ color: on ? "var(--fm-accent-text)" : "var(--fm-ink-3)" }}
            >
              {t.label}
            </Link>
          );
        })}
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-0 h-0.5 rounded-full motion-safe:transition-[left] motion-safe:duration-200"
          style={{
            background: "var(--of-grad)",
            width: "25%",
            left: `${idx * 25}%`,
          }}
        />
      </div>
    </div>
  );
}
