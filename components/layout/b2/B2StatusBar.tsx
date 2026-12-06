"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/components/layout/ThemeProvider";
import { BrandMark } from "@/components/layout/BrandMark";
import { AuthMenu } from "@/components/auth/AuthMenu";
import { SearchBox } from "@/components/layout/SearchBox";
import { B2TopChannels } from "./B2TopChannels";

/**
 * B 控制台「状态栏」：接缝边框 + 等宽字上标，替代原顶栏的 sticky 区域。
 * 高度保持 56px，避免既有页面的 top-17 吸顶偏移错位。
 */
export function B2StatusBar() {
  const path = usePathname();
  const { t, lang, toggle } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const zh = lang === "zh";
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);

  const time = now
    ? new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false }).format(now)
    : "--:--";
  const date = now
    ? new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", weekday: "short" }).format(now)
    : "";
  const themeLabel = theme === "dark" ? (zh ? "切换到浅色" : "Switch to light") : (zh ? "切换到深色" : "Switch to dark");
  const onHome = path === "/";

  return (
    <header className="b2-status sticky top-0 z-40">
      <Link href="/" className="b2-status-cell b2-status-id flex items-center gap-2 px-3" aria-label={zh ? "看台首页" : "THE STAND home"}>
        <BrandMark size={22} />
        <b className="hidden text-[12px] tracking-[0.18em] lg:inline">THE STAND</b>
        <span className="hidden text-[11px] tracking-[0.14em] text-ink-3 lg:inline">CONTROL</span>
      </Link>

      {/* 频道轨（原左侧 76px 边栏）平移到顶端并水平居中；绝对定位，不改变左右分组布局 */}
      <div className="b2-topchn-slot"><B2TopChannels /></div>

      <span className="b2-status-cell b2-status-mid hidden items-center gap-2 sm:flex" aria-hidden>
        <i className={`b2-lamp ${onHome ? "is-on" : ""}`} />
        <span className="b2-status-live">{onHome ? "ON AIR" : "STANDBY"}</span>
      </span>

      <span className="b2-status-cell b2-status-tick hidden flex-1 md:flex" aria-hidden />

      <span className="b2-status-cell b2-status-mid hidden text-[11px] text-ink-3 md:flex">{date}</span>
      <span className="b2-status-cell b2-status-mid hidden items-center gap-1 text-[12px] font-bold tabular-nums md:flex">
        {time}<small className="text-[10px] font-medium text-ink-3">UTC+08</small>
      </span>

      <div className="b2-status-cell ml-auto flex items-center gap-1 border-l-0">
        <div className="hidden md:flex"><SearchBox /></div>
        <Link href="/search" aria-label={zh ? "搜索" : "Search"} className="b2-icon-btn inline-flex md:hidden">
          <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>
        </Link>
        <AuthMenu />
        <button type="button" onClick={toggle} lang={zh ? "en" : "zh"} aria-label={zh ? "Switch to English" : "切换到中文"} className="b2-icon-btn hidden md:inline-flex fs-12 font-semibold tracking-wide">{zh ? "EN" : "中"}</button>
        <button type="button" onClick={toggleTheme} aria-label={themeLabel} title={t("theme")} className="b2-icon-btn inline-flex">
          {theme === "light" ? (
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" /></svg>
          ) : (
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square"><circle cx="12" cy="12" r="4.2" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" /></svg>
          )}
        </button>
        <Link href="/settings" aria-label={zh ? "设置" : "Settings"} className="b2-icon-btn inline-flex">
          <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>
        </Link>
      </div>
    </header>
  );
}
