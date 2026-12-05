"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, CircleDot, Newspaper, Search, Trophy } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { isNavActive } from "./navMatch";

/**
 * 移动端底部导航。
 *
 * 图标统一用 lucide（同一 24 视框、同一描边粗细），字号/行高由 `LABEL_CLASS` 一处控制——
 * 之前五个图标是手绘 SVG、描边覆盖率不一样，加上标签没有固定行高，在部分安卓机型上
 * 会被系统「字体放大」按块拉伸出不同大小，看起来像字体不一致（用户反馈的问题）。
 */
const ITEMS = [
  { href: "/", key: "matches", icon: CircleDot, size: 21 },
  { href: "/news", key: "news", icon: Newspaper, size: 21 },
  // 双向箭头的墨迹只有 16×18（其余图标都占满 20×20），单独放大到 23px 才和其它图标一样大
  { href: "/transfers", key: "transfers", icon: ArrowLeftRight, size: 23 },
  { href: "/all-leagues", key: "leagues", icon: Trophy, size: 21 },
  // 放大镜墨迹 18×18，同上补到 23px
  { href: "/search", key: "search", icon: Search, size: 23 },
];

/**
 * 五个标签必须完全同字号、同行高，改一处等于改全部。
 * fs-14 自带行高（lead 约定：fs-* 会压过同元素的 leading-*），这里不再叠 leading。
 */
const LABEL_CLASS = "block whitespace-nowrap fs-14 font-semibold tracking-normal";
const ICON_CLASS = "shrink-0";

/**
 * 栏高 56px（h-14，4px 网格）。app/layout.tsx 的页脚垫高用同一个值 + 安全区，
 * 改这里时两处一起改。
 */
export function BottomNav() {
  const path = usePathname();
  const { t, lang } = useI18n();

  const active = (href: string) => isNavActive(path, href);

  return (
    <nav
      aria-label={lang === "zh" ? "主导航" : "Main"}
      className="fm-glass-bar fixed inset-x-0 bottom-0 z-40 border-t border-line md:hidden"
      style={{
        paddingBottom: "max(env(safe-area-inset-bottom), var(--tg-safe-bottom, 0px))",
      }}
    >
      <div className="flex h-14 items-stretch">
        {ITEMS.map((it) => {
          const on = active(it.href);
          const Icon = it.icon;
          return (
            <Link
              key={it.href}
              href={it.href}
              aria-current={on ? "page" : undefined}
              /* 毛玻璃底下可能透出任意内容：未选中用 ink-3，选中用强调色文字令牌 */
              className={`fm-focus-inset relative flex flex-1 flex-col items-center justify-center gap-1 ${
                on ? "text-brand-text" : "text-ink-3"
              }`}
            >
              {on && (
                <span aria-hidden className="absolute top-0 h-0.5 w-7 rounded-full bg-brand" />
              )}
              {/* 选中项描边加粗，和选中色一起变化（不只靠颜色区分） */}
              <Icon
                className={ICON_CLASS}
                width={it.size}
                height={it.size}
                strokeWidth={on ? 2.4 : 1.9}
                aria-hidden
              />
              <span className={LABEL_CLASS}>{t(it.key)}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
