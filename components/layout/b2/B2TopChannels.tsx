"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { isNavActive } from "@/components/layout/navMatch";

/** B 控制台频道（号 + 中英标签），从原左侧频道轨平移到顶端居中导航后共用。 */
export const B2_CHANNELS: { href: string; zh: string; en: string }[] = [
  { href: "/", zh: "比分", en: "SCORES" },
  { href: "/news", zh: "新闻", en: "NEWS" },
  { href: "/transfers", zh: "转会", en: "DEALS" },
  { href: "/all-leagues", zh: "联赛", en: "LEAGUES" },
  { href: "/fifaranking", zh: "FIFA", en: "FIFA" },
  { href: "/tv-guide", zh: "电视", en: "TV" },
  { href: "/lineup-builder", zh: "阵容", en: "LINEUP" },
];

const FOOT = [
  { href: "/faq", code: "08", zh: "帮助", en: "FAQ" },
  { href: "/settings", code: "09", zh: "设置", en: "SET" },
];

/** 顶端居中导航：频道 01–07 + 08 帮助 / 09 设置。绝对定位居中，不改左右分组布局。
 *  明暗切换已收敛到右侧操作组的月亮/太阳图标（唯一入口），此处不再重复。 */
export function B2TopChannels() {
  const path = usePathname();
  const { lang } = useI18n();
  const zh = lang === "zh";

  return (
    <nav className="b2-topchn" aria-label={zh ? "频道" : "Channels"} data-b2-topchn>
      {B2_CHANNELS.map((c, i) => {
        const on = c.href === "/" ? path === "/" : isNavActive(path, c.href);
        return (
          <Link key={c.href} href={c.href} title={zh ? c.zh : c.en} aria-current={on ? "page" : undefined} className={on ? "is-on" : ""}>
            <i>{String(i + 1).padStart(2, "0")}</i>
            <span className="b2-topchn-lbl">{zh ? c.zh : c.en}</span>
          </Link>
        );
      })}
      {FOOT.map((f) => {
        const on = isNavActive(path, f.href);
        return (
          <Link key={f.href} href={f.href} title={zh ? f.zh : f.en} aria-current={on ? "page" : undefined} className={on ? "is-on" : ""}>
            <i>{f.code}</i>
            <span className="b2-topchn-lbl">{zh ? f.zh : f.en}</span>
          </Link>
        );
      })}
    </nav>
  );
}
