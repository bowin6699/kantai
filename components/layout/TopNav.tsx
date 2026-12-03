"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "./ThemeProvider";
import { BrandLockup } from "./BrandMark";
import { FontScaleMenu } from "./FontScaleMenu";
import { AuthMenu } from "@/components/auth/AuthMenu";
import { SearchBox } from "./SearchBox";

/**
 * 主导航。
 *
 * 前 6 项走 i18n 字典（`lib/i18n.tsx` 本轮为白名单外，不新增 key）；
 * 末两项「阵容搭建 / 帮助」是本次新增页面，标签直接写中英文面量，
 * 因此带 `staticLabel` 而不走 `t()`。
 */
const NAV: { href: string; key?: string; staticLabel?: { zh: string; en: string } }[] = [
  { href: "/", key: "matches" },
  { href: "/news", key: "news" },
  { href: "/transfers", key: "transfers" },
  { href: "/all-leagues", key: "leagues" },
  { href: "/tv-guide", key: "tvGuide" },
  { href: "/fifaranking", key: "fifaRanking" },
  { href: "/lineup-builder", staticLabel: { zh: "阵容搭建", en: "Lineup Builder" } },
  { href: "/faq", staticLabel: { zh: "帮助", en: "FAQ" } },
];

export function TopNav() {
  const path = usePathname();
  const { t, lang, toggle } = useI18n();
  const { theme, toggleTheme } = useTheme();

  const active = (href: string) =>
    href === "/" ? path === "/" : path.startsWith(href);

  return (
    <header
      className="fm-glass-nav sticky top-0 z-40 border-b"
      style={{
        borderColor: "var(--fm-line)",
      }}
    >
      {/* 顶部细装饰线：蓝→酒红渐变（绝对定位，不改变 56px 头部高度） */}
      <div
        aria-hidden
        className="of-grad-bar absolute inset-x-0 top-0 h-[2px] opacity-90"
      />
      <div className="mx-auto flex h-[56px] w-full max-w-[1400px] items-center gap-3 px-3 lg:px-6 xl:px-9 xl:gap-5">
        <Link href="/" className="flex shrink-0 items-center">
          <BrandLockup />
        </Link>

        <nav className="hidden flex-1 items-center gap-0.5 md:flex xl:gap-1">
          {NAV.map((n) => {
            const on = active(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                data-nav=""
                className="t-nav fm-focus relative shrink-0 whitespace-nowrap px-2 py-[15px] transition-colors xl:px-2.5"
                style={{ color: on ? "var(--color-brand)" : "var(--fm-ink-2)" }}
              >
                {n.staticLabel ? n.staticLabel[lang === "zh" ? "zh" : "en"] : t(n.key as string)}
                <span
                  aria-hidden
                  className="absolute inset-x-2.5 bottom-0 h-[2px] transition-opacity"
                  style={{
                    background: on
                      ? "var(--of-grad)"
                      : "transparent",
                  }}
                />
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <SearchBox />

          {/* 手机端搜索入口在底部导航，顶栏不再重复放 */}
          <AuthMenu />

          <div className="hidden sm:block">
            <FontScaleMenu />
          </div>

          <Link
            href="/favourites"
            title="关注"
            className="fm-focus hidden rounded-[6px] p-2 transition-colors hover:bg-[var(--fm-hover)] sm:inline-flex"
            style={{ color: "var(--fm-ink-3)" }}
          >
            <StarIcon />
          </Link>

          <Link
            href="/settings"
            title="设置"
            className="fm-focus rounded-[6px] p-2 transition-colors hover:bg-[var(--fm-hover)]"
            style={{ color: "var(--fm-ink-3)" }}
          >
            <GearIcon />
          </Link>

          <button
            onClick={toggle}
            title={lang === "zh" ? "Switch to English" : "切换到中文"}
            className="fm-focus hidden rounded-[6px] px-2 py-1.5 fs-12 font-semibold tracking-wide transition-colors hover:bg-[var(--fm-hover)] sm:block"
            style={{ color: "var(--fm-ink-3)" }}
          >
            {lang === "zh" ? "EN" : "中"}
          </button>

          <button
            onClick={toggleTheme}
            title={t("theme")}
            className="fm-focus rounded-[6px] p-2 transition-colors hover:bg-[var(--fm-hover)]"
            style={{ color: "var(--fm-ink-3)" }}
          >
            {theme === "light" ? <MoonIcon /> : <SunIcon />}
          </button>
        </div>
      </div>
    </header>
  );
}

function StarIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.6l2.6 5.3 5.9.85-4.25 4.15 1 5.9L12 17l-5.25 2.8 1-5.9L3.5 9.75l5.9-.85L12 3.6z" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.87-.34 1.7 1.7 0 00-1 1.56V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.11-1.56 1.7 1.7 0 00-1.87.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.7 1.7 0 004.6 15a1.7 1.7 0 00-1.56-1H3a2 2 0 110-4h.1A1.7 1.7 0 004.6 8.9a1.7 1.7 0 00-.34-1.87l-.06-.06a2 2 0 112.83-2.83l.06.06A1.7 1.7 0 009 4.6a1.7 1.7 0 001-1.56V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.56 1.7 1.7 0 001.87-.34l.06-.06a2 2 0 112.83 2.83l-.06.06A1.7 1.7 0 0019.4 9v.1a1.7 1.7 0 001.56 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
    </svg>
  );
}
