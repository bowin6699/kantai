"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n";
// B 控制台页签样式（编号 + 下划线激活 + 吸顶横滚）；联赛/球队页共用本组件，样式一起生效
import "./matchConsole.css";

export interface TabItem {
  key: string;
  labelKey: string;
  href: string;
}

/**
 * 比赛/联赛/球队页签条（方向 B「控制台」）。
 *
 * · 方角 + 1px 分隔线 + 等宽编号（`01`…），激活态 = 电传青底 + 2px 下划线，不再用滑动的药丸；
 * · `position: sticky` 由 CSS 承担（`top` 仍由 `stickyTop` 传入，保持调用方 API 不变），
 *   手机上横向滚动、隐藏滚动条，零横向溢出；
 * · `data-key` / `data-tab` / `data-active` / `aria-current` 全部保留，门禁与锚点不受影响。
 */
export function TabsBar({
  tabs,
  active,
  stickyTop = 56,
  numbered = false,
}: {
  tabs: TabItem[];
  active: string;
  stickyTop?: number;
  /** 编号页签（比赛页用）：01 赛况 / 02 阵容 …；联赛、球队页保持纯文字 */
  numbered?: boolean;
}) {
  const { t } = useI18n();

  return (
    <div className="mcb-tabs" style={{ top: stickyTop }}>
      {tabs.map((tb, i) => {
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
            className="mcb-tab fm-focus-inset"
          >
            {numbered && <i aria-hidden>{String(i + 1).padStart(2, "0")}</i>}
            <span>{t(tb.labelKey)}</span>
          </Link>
        );
      })}
    </div>
  );
}
