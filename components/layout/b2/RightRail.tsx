import Link from "next/link";
import type { ReactNode } from "react";

export type RailItem = { label: string; value?: string; href?: string };

/**
 * B 控制台右栏（1440 三栏的第三栏）。
 * · 中栏给结论，右栏给「判定依据 / 相关入口」；
 * · 只在 ≥1280px 出现（见 b-console.css 的 .b2-rail-page 规则），390 不渲染；
 * · 行命中区 ≥44px（min-height 44），整栏 280–300px。
 */
export function RightRail({
  title,
  code = "REL",
  src,
  items,
  more,
  children,
  className = "",
}: {
  title: string;
  code?: string;
  src?: string;
  items: RailItem[];
  more?: { href: string; label: string }[];
  children?: ReactNode;
  className?: string;
}) {
  return (
    <aside className={`b2-rail ${className}`} data-b2-rail aria-label={title}>
      <div className="b2-rail-head">
        <b>{code}</b>
        <span>{title}</span>
        {src ? <i>{src}</i> : null}
      </div>
      <div className="b2-rail-body">
        {items.map((it) =>
          it.href ? (
            <Link key={it.label} href={it.href} className="b2-rail-row b2-rail-link">
              <span>{it.label}</span>
              {it.value ? <em>{it.value}</em> : <i aria-hidden>→</i>}
            </Link>
          ) : (
            <div key={it.label} className="b2-rail-row">
              <span>{it.label}</span>
              {it.value ? <em>{it.value}</em> : null}
            </div>
          ),
        )}
        {children}
      </div>
      {more?.length ? (
        <div className="b2-rail-more">
          {more.map((m) => (
            <Link key={m.href} href={m.href}>
              {m.label} →
            </Link>
          ))}
        </div>
      ) : null}
    </aside>
  );
}
