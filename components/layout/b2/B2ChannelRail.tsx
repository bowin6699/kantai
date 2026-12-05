"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/components/layout/ThemeProvider";
import { isNavActive } from "@/components/layout/navMatch";

/** B 控制台「频道轨」：桌面端左侧固定 76px，编号频道 + 设置/帮助 + 日夜开关。 */
const CHANNELS: { href: string; key: string; zh: string; en: string }[] = [
  { href: "/", key: "matches", zh: "比分", en: "SCORES" },
  { href: "/news", key: "news", zh: "新闻", en: "NEWS" },
  { href: "/transfers", key: "transfers", zh: "转会", en: "DEALS" },
  { href: "/all-leagues", key: "leagues", zh: "联赛", en: "LEAGUES" },
  { href: "/fifaranking", key: "fifaRanking", zh: "FIFA", en: "FIFA" },
  { href: "/tv-guide", key: "tvGuide", zh: "电视", en: "TV" },
  { href: "/lineup-builder", key: "", zh: "阵容", en: "LINEUP" },
];

export function B2ChannelRail() {
  const path = usePathname();
  const { lang } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const zh = lang === "zh";
  const label = (c: { zh: string; en: string }) => (zh ? c.zh : c.en);

  return (
    <aside className="b2-rail hidden lg:flex" aria-label={zh ? "频道" : "Channels"}>
      <Link href="/" className="b2-rail-brand" aria-label={zh ? "看台首页" : "THE STAND home"}>
        <b>{zh ? "看台" : "STAND"}</b>
        <small>STAND</small>
      </Link>
      <nav className="b2-rail-ch">
        {CHANNELS.map((c, i) => {
          const on = c.href === "/" ? path === "/" : isNavActive(path, c.href);
          return (
            <Link key={c.href} href={c.href} aria-current={on ? "page" : undefined} className={on ? "is-on" : ""}>
              <i>{String(i + 1).padStart(2, "0")}</i>
              <span>{label(c)}</span>
            </Link>
          );
        })}
      </nav>
      <div className="b2-rail-foot">
        <Link href="/faq" aria-current={isNavActive(path, "/faq") ? "page" : undefined} className="b2-rail-mini">
          <i>08</i><span>{zh ? "帮助" : "FAQ"}</span>
        </Link>
        <Link href="/settings" aria-current={isNavActive(path, "/settings") ? "page" : undefined} className="b2-rail-mini">
          <i>09</i><span>{zh ? "设置" : "SET"}</span>
        </Link>
        <button type="button" onClick={toggleTheme} className="b2-rail-theme" aria-label={theme === "dark" ? "DAY" : "NITE"}>
          <span className={theme === "light" ? "is-on" : ""}>DAY</span>
          <span className={theme === "dark" ? "is-on" : ""}>NITE</span>
        </button>
      </div>
    </aside>
  );
}
