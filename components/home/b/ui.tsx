"use client";

import { useId } from "react";

/**
 * B 控制台通用件（只在首页用）。
 *
 * 设计标准：看台-UI-设计沙盒/prototypes/b2/home.html + b2.css。
 * 皮肤层 app/b-console.css 只提供 --b-* 令牌，**不提供任何配套类**（.tile-h/.chip/.sbox/.grp… 都是原型独有），
 * 所以这里用 Tailwind arbitrary value 直接引用 --b-*：颜色/圆角/边线全部走令牌，不硬编码新色值。
 * 字号只能用 .fs-10/.fs-12/.fs-13/.fs-14/.fs-15/.fs-16/.fs-20/.fs-24 这 8 档（app/globals.css 的硬规则）。
 */

/* ── 拼屏瓦片：SRC/RUN/PGM/SIDE 一致的「标签 + 标题 + 元信息」头 ─────────── */

export function Tile({
  src,
  title,
  meta,
  action,
  children,
  className = "",
  bodyClassName = "",
  titleClassName = "fs-13",
}: {
  /** 左上角方差的频道缩写（SRC/RUN/PGM/KPI…），视觉等同原型 .tile-h > .src */
  src: string;
  title: React.ReactNode;
  /** 标题右侧的等宽小字（场次数、直播数…） */
  meta?: React.ReactNode;
  /** 头栏最右：按钮或链接 */
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  /** 标题字号（默认 fs-13；首页个别瓦片按需放大） */
  titleClassName?: string;
}) {
  const hid = useId();
  return (
    <section
      aria-labelledby={hid}
      className={`flex min-w-0 flex-col overflow-clip rounded-[var(--b-radius)] border border-line bg-card ${className}`}
    >
      <div className="flex min-h-9 items-stretch border-b border-line bg-[var(--b-surface-2)]">
        <span
          aria-hidden
          className="grid min-w-14 shrink-0 place-items-center border-r border-line px-2 fs-10 font-extrabold tracking-[0.14em] text-[var(--b-accent)] uppercase"
        >
          {src}
        </span>
        <h2
          id={hid}
          className={`min-w-0 flex-1 self-center truncate px-3 font-bold text-[var(--b-text)] ${titleClassName}`}
        >
          {title}
        </h2>
        {meta ? (
          <span className="shrink-0 self-center px-1 fs-10 font-bold tracking-[0.1em] text-[var(--b-text-3)] uppercase tabular-nums">
            {meta}
          </span>
        ) : null}
        {action ? <span className="flex shrink-0 items-center pr-1">{action}</span> : null}
      </div>
      <div className={`min-w-0 flex-1 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

/* ── 比分盒：两个墨色方块（原型 .sbox）──────────────────────────────────── */

export function ScoreBox({
  home,
  away,
  pre = false,
  size = "md",
  label,
}: {
  home?: number | null;
  away?: number | null;
  /** 未开赛（或没有比分）：显示 – – */
  pre?: boolean;
  size?: "sm" | "md" | "lg";
  /** 读屏文字：比分盒本身对读屏隐藏，由行/卡的 aria-label 承担 */
  label?: string;
}) {
  const cell = pre
    ? "border border-[var(--b-line-2)] text-[var(--b-text-2)]"
    : "bg-[var(--b-inv)] text-[var(--b-inv-text)]";
  const dim =
    size === "lg"
      ? "h-9 w-10 fs-20"
      : size === "sm"
        ? "h-6 w-6.5 fs-14"
        : "h-7 w-7 fs-16";
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5" aria-hidden title={label}>
      <b className={`grid ${dim} place-items-center rounded-[3px] font-extrabold tabular-nums ${cell}`}>
        {pre ? "–" : home}
      </b>
      <b className={`grid ${dim} place-items-center rounded-[3px] font-extrabold tabular-nums ${cell}`}>
        {pre ? "–" : away}
      </b>
    </span>
  );
}

/* ── 状态标签：原型 .chip 的 live/ht/ft/pre/pp/tag 变体 ─────────────────── */

export type TagKind = "live" | "ht" | "ft" | "pre" | "pp" | "tag" | "data";

const TAG_STYLE: Record<TagKind, string> = {
  live: "bg-[var(--b-live)] text-[var(--b-on-accent)]",
  ht: "text-[var(--b-live)] shadow-[inset_0_0_0_1.5px_var(--b-live)]",
  ft: "bg-[var(--b-inv)] text-[var(--b-inv-text)]",
  pre: "text-[var(--b-text-2)] shadow-[inset_0_0_0_1px_var(--b-line-2)]",
  pp: "line-through text-[var(--b-text-3)] shadow-[inset_0_0_0_1px_var(--b-line-2)]",
  tag: "bg-[var(--b-accent-fill)] text-[var(--b-on-accent)]",
  data: "text-[var(--b-data)] shadow-[inset_0_0_0_1px_var(--b-data)]",
};

export function StatusTag({
  kind,
  children,
  lamp = false,
  className = "",
}: {
  kind: TagKind;
  children: React.ReactNode;
  /** live 变体前面的呼吸灯 */
  lamp?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-[3px] px-2 fs-10 font-extrabold tracking-[0.12em] whitespace-nowrap uppercase ${TAG_STYLE[kind]} ${className}`}
    >
      {lamp ? <i aria-hidden className="fm-pulse inline-block size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

/* ── 小工具 ────────────────────────────────────────────────────────────── */

/** 直播进度：分钟 → 0-100（HT 视为 50，完场 100）。用于 PGM 卡的进度轨。 */
export function progressOf(minute: number | null, finished: boolean): number {
  if (finished) return 100;
  if (minute === null) return 0;
  return Math.max(0, Math.min(100, (minute / 90) * 100));
}
