import Link from "next/link";

const TABS = [
  { key: "overview", label: "概览", code: "OVR" },
  { key: "stats", label: "数据", code: "STA" },
  { key: "matches", label: "比赛", code: "LOG" },
  { key: "career", label: "生涯", code: "CAR" },
] as const;

/**
 * 球员页 tab 栏（方向 B「控制台」）。
 *
 * · 外观：方角 + 发丝线 + 等宽编号（OVR / STA / LOG / CAR），激活态用 3px 内阴影
 *   下划线（B 的 `.tabs a[aria-current=page]`），不再用滑动的渐变色块；
 * · 结构：仍然必须放在卡片外 —— `overflow-hidden` 的祖先会让 `position: sticky`
 *   失效，所以页面结构是「实体页头 → tab 栏 → 内容板块」三段；
 * · 吸顶逻辑一个字没动：`sticky top-14 z-30`（门禁 B2 按 tabsTop ≤ 58 与
 *   elementFromPoint(300, 64) 校验），`data-p8="tabs"` / `data-p8-key` /
 *   `data-tab` / `data-active` / `aria-current` 全部保留。
 */
export function PlayerTabs({
  playerId,
  active,
}: {
  playerId: string | number;
  active: string;
}) {
  return (
    <div
      data-p8="tabs"
      className="pcb-tabs sticky top-14 z-30 border-b md:border-x"
      style={{
        // 全局导航会随页面滚走，这里固定吸顶即可（门禁 B2 亦按 top≈0 校验）
        borderColor: "var(--b-line)",
      }}
    >
      <div className="relative flex w-full">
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
              className="pcb-tab t-tab flex min-h-row flex-1 items-center justify-center text-center transition-colors"
            >
              <i aria-hidden className="pcb-tab-i">
                {t.code}
              </i>
              <span>{t.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
