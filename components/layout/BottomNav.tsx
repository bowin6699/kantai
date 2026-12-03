"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, CircleDot, Newspaper, Search, Trophy } from "lucide-react";
import { useI18n } from "@/lib/i18n";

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

/** 五个标签必须完全同字号、同行高，改一处等于改全部。 */
const LABEL_CLASS =
  "block whitespace-nowrap fs-14 font-semibold leading-[1.05] tracking-normal";
const ICON_CLASS = "shrink-0";

export function BottomNav() {
  const path = usePathname();
  const { t } = useI18n();

  const active = (href: string) =>
    href === "/" ? path === "/" : path.startsWith(href);

  return (
    <nav
      className="fm-glass-bar fixed inset-x-0 bottom-0 z-40 border-t md:hidden"
      style={{
        borderColor: "var(--fm-line)",
        paddingBottom: "max(env(safe-area-inset-bottom), var(--tg-safe-bottom, 0px))",
      }}
    >
      <div className="flex h-[58px] items-stretch">
        {ITEMS.map((it) => {
          const on = active(it.href);
          const Icon = it.icon;
          return (
            <Link
              key={it.href}
              href={it.href}
              className="relative flex flex-1 flex-col items-center justify-center gap-0.5"
              style={{ color: on ? "var(--color-brand)" : "var(--fm-ink-4)" }}
            >
              {on && (
                <span
                  className="absolute top-0 h-[2.5px] w-7 rounded-full"
                  style={{ background: "var(--color-brand)" }}
                />
              )}
              <Icon
                className={ICON_CLASS}
                width={it.size}
                height={it.size}
                strokeWidth={1.9}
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
