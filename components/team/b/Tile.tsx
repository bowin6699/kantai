import { useId } from "react";

/**
 * 球队页 B 控制台公共件（服务端 / 客户端组件都能用，无 hooks 副作用）。
 *
 * 设计标准：看台-UI-设计沙盒/prototypes/b2/team-*.html + data-pages.css 的
 * `.tile-h` / `.s8` / `.s16` / `.kv`；类名与令牌在 components/team/teamConsole.css
 * （tmb- 前缀，颜色只取 --b-*，不硬编码色值）。
 *
 * <Tile>      = 面板块：左上等宽「信源」标签（FIX/RES/DAT…）+ 标题 + 右侧元信息 / 动作
 * <SectionHead> = 页面内的段标题（8px 青色方块 + 大写小标），用于把多块面板归组
 */

export function Tile({
  src,
  title,
  meta,
  action,
  children,
  className = "",
  bodyClassName = "",
}: {
  /** 左上角信源标签：3–4 个大写字母（PGM/FIX/RES/DAT…） */
  src: string;
  /** 面板标题（h2，读屏按标题跳转） */
  title: React.ReactNode;
  /** 标题右侧的等宽小字（场次数、人数…） */
  meta?: React.ReactNode;
  /** 最右侧按钮或链接 */
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  const hid = useId();
  return (
    <section
      aria-labelledby={hid}
      className={`tmb-tile flex min-w-0 flex-col ${className}`}
    >
      <div className="tmb-th">
        <span className="src" aria-hidden>
          {src}
        </span>
        <h2 id={hid}>{title}</h2>
        {meta ? <span className="meta">{meta}</span> : null}
        {action ? <span className="act">{action}</span> : null}
      </div>
      <div className={`tmb-body min-w-0 flex-1 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export function SectionHead({
  children,
  meta,
}: {
  children: React.ReactNode;
  meta?: React.ReactNode;
}) {
  return (
    <h2 className="tmb-sec">
      <span className="tmb-sec-mark" aria-hidden />
      {children}
      {meta ? <span className="meta">{meta}</span> : null}
    </h2>
  );
}
