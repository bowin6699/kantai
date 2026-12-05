"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "./ThemeProvider";
import { BrandLockup } from "./BrandMark";
import { FontScaleMenu } from "./FontScaleMenu";
import { AuthMenu } from "@/components/auth/AuthMenu";
import { SearchBox } from "./SearchBox";
import { isNavActive } from "./navMatch";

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

/**
 * 顶栏图标按钮：视觉 36×36（--control-h），.fm-hit 把命中区扩到 44×44；
 * 相邻按钮间距 8px，扩展区（每侧 4px）正好相接、不互相覆盖。
 */
// display 不放进常量：与 hidden/sm:inline-flex 同列时 CSS 顺序会让 inline-flex 压过 hidden
const ICON_BTN =
  "fm-hit size-9 shrink-0 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-hover";

export function TopNav() {
  const path = usePathname();
  const { t, lang, toggle } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const zh = lang === "zh";

  const active = (href: string) => isNavActive(path, href);

  const themeLabel =
    theme === "dark"
      ? zh ? "切换到浅色外观" : "Switch to light appearance"
      : zh ? "切换到深色外观" : "Switch to dark appearance";

  return (
    <header className="fm-glass-nav sticky top-0 z-40 border-b border-line">
      {/* 顶部细装饰线：蓝→酒红渐变（绝对定位，不改变 56px 头部高度） */}
      <div
        aria-hidden
        className="of-grad-bar absolute inset-x-0 top-0 h-0.5 opacity-90"
      />
      {/* 右侧按钮组按宽度收紧，任何宽度都不溢出：
          <640   登录、设置、外观（搜索在底部导航，字号/语言在设置页）
          640+   + 关注
          768+   + 搜索图标（进 /search；底部导航从这一档起隐藏）
          1024+  + 字号、语言
          1280+  搜索图标换成搜索框，登录显示文字
          导航条放不下时（英文、大字号）横向滚动，右侧按钮组始终完整可见。 */}
      <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center gap-2 px-3 lg:gap-3 lg:px-6 xl:gap-5 xl:px-9">
        <Link
          href="/"
          aria-label={zh ? "看台首页" : "THE STAND home"}
          className="fm-hit flex shrink-0 items-center rounded-md"
        >
          <BrandLockup />
        </Link>

        <nav
          aria-label={zh ? "主导航" : "Main"}
          className="fm-no-scrollbar hidden min-w-0 flex-1 items-center self-stretch overflow-x-auto md:flex xl:gap-1"
        >
          {NAV.map((n) => {
            const on = active(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                data-nav=""
                aria-current={on ? "page" : undefined}
                className={`t-nav fm-focus-inset relative flex h-12 shrink-0 items-center whitespace-nowrap px-2 transition-colors xl:px-3 ${
                  on ? "text-brand-text" : "text-ink-2"
                }`}
              >
                {n.staticLabel ? n.staticLabel[zh ? "zh" : "en"] : t(n.key as string)}
                <span
                  aria-hidden
                  className="absolute inset-x-2 bottom-0 h-0.5 rounded-full transition-opacity xl:inset-x-3"
                  style={{ background: on ? "var(--of-grad)" : "transparent" }}
                />
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
          <SearchBox />

          {/* 768–1279 放不下搜索框，用图标进搜索页；手机端搜索入口在底部导航 */}
          <Link
            href="/search"
            aria-label={zh ? "搜索" : "Search"}
            title={zh ? "搜索" : "Search"}
            className={`${ICON_BTN} hidden md:inline-flex xl:hidden`}
          >
            <SearchIcon />
          </Link>

          <AuthMenu />

          <div className="hidden lg:block">
            <FontScaleMenu />
          </div>

          <Link
            href="/favourites"
            aria-label={zh ? "我的关注" : "Favourites"}
            title={zh ? "我的关注" : "Favourites"}
            className={`${ICON_BTN} hidden sm:inline-flex`}
          >
            <StarIcon />
          </Link>

          <Link
            href="/settings"
            aria-label={zh ? "设置" : "Settings"}
            title={zh ? "设置" : "Settings"}
            className={`${ICON_BTN} inline-flex`}
          >
            <GearIcon />
          </Link>

          {/* 按钮名用目标语言书写，lang 让读屏按该语言朗读 */}
          <button
            type="button"
            onClick={toggle}
            lang={zh ? "en" : "zh"}
            aria-label={zh ? "Switch to English" : "切换到中文"}
            title={zh ? "Switch to English" : "切换到中文"}
            className={`${ICON_BTN} hidden fs-12 font-semibold tracking-wide lg:inline-flex`}
          >
            {zh ? "EN" : "中"}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={themeLabel}
            title={t("theme")}
            className={`${ICON_BTN} inline-flex`}
          >
            {theme === "light" ? <MoonIcon /> : <SunIcon />}
          </button>
        </div>
      </div>
    </header>
  );
}

function SearchIcon() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </svg>
  );
}

function StarIcon() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.6l2.6 5.3 5.9.85-4.25 4.15 1 5.9L12 17l-5.25 2.8 1-5.9L3.5 9.75l5.9-.85L12 3.6z" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.87-.34 1.7 1.7 0 00-1 1.56V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.11-1.56 1.7 1.7 0 00-1.87.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.7 1.7 0 004.6 15a1.7 1.7 0 00-1.56-1H3a2 2 0 110-4h.1A1.7 1.7 0 004.6 8.9a1.7 1.7 0 00-.34-1.87l-.06-.06a2 2 0 112.83-2.83l.06.06A1.7 1.7 0 009 4.6a1.7 1.7 0 001-1.56V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.56 1.7 1.7 0 001.87-.34l.06-.06a2 2 0 112.83 2.83l-.06.06A1.7 1.7 0 0019.4 9v.1a1.7 1.7 0 001.56 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
    </svg>
  );
}
