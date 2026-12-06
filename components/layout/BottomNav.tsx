"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { isNavActive } from "./navMatch";

/**
 * 移动端底部频道条（B 版）：编号 + 中文频道名，B 外壳的一部分。
 * 栏高 56px 与 app/layout.tsx 的页脚垫高一致，改这里时两处一起改。
 */
const ITEMS = [
  { href: "/", key: "matches" },
  { href: "/news", key: "news" },
  { href: "/transfers", key: "transfers" },
  { href: "/all-leagues", key: "leagues" },
  { href: "/search", key: "search" },
];

/**
 * 栏高 56px（h-14，4px 网格）。app/layout.tsx 的页脚垫高用同一个值 + 安全区，
 * 改这里时两处一起改。
 */
export function BottomNav() {
  const path = usePathname();
  const { t, lang } = useI18n();

  const active = (href: string) => isNavActive(path, href);

  const CODE = ["01", "02", "03", "04", "05"];
  return (
    <nav
      aria-label={lang === "zh" ? "主导航" : "Main"}
      className="b2-mnav lg:hidden"
      style={{
        paddingBottom: "max(env(safe-area-inset-bottom), var(--tg-safe-bottom, 0px))",
      }}
    >
      <div className="b2-mnav-row">
        {ITEMS.map((it, i) => {
          const on = active(it.href);
          return (
            <Link
              key={it.href}
              href={it.href}
              aria-current={on ? "page" : undefined}
              className={`b2-mnav-item${on ? " is-on" : ""}`}
            >
              <span className="b2-mnav-code">{CODE[i]}</span>
              <span className="b2-mnav-label">{t(it.key)}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
