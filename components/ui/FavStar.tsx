"use client";

import { useFavourites, type FavKind } from "@/lib/favourites";

/**
 * 关注星标（切换按钮）。
 * - 视觉 = size + 8px（p-1），.fm-hit 把命中区扩到 44×44；调用处左右至少留 8px 间距。
 * - 已关注：金色填充（--gold）+ 金色描边墨（--gold-ink，白底/暗底都 ≥3:1）；
 *   未关注：ink-3 描边。
 * - 读屏：名称固定为「关注 {label}」，状态由 aria-pressed 表达（名称不随状态变，
 *   否则会读成「取消关注…，已按下」）；title 仍给鼠标用户显示「关注 / 取消关注」。
 * - `label`：读屏用的显示名（如中文队名），缺省用 `name`；`name` 照旧写入关注列表。
 */
export function FavStar({
  kind,
  id,
  name,
  label,
  size = 18,
}: {
  kind: FavKind;
  id: number;
  name: string;
  label?: string;
  size?: number;
}) {
  const { isFav, toggle } = useFavourites();
  const on = isFav(kind, id);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle({ kind, id, name });
      }}
      aria-pressed={on}
      aria-label={`关注 ${label ?? name}`}
      title={on ? "取消关注" : "关注"}
      className={`hv-sm fm-hit grid shrink-0 place-items-center rounded-full p-1 transition-transform motion-safe:active:scale-90 ${
        on ? "text-gold-ink" : "text-ink-3"
      }`}
    >
      <svg
        aria-hidden
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={on ? "var(--gold)" : "none"}
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 3.6l2.6 5.3 5.9.85-4.25 4.15 1 5.9L12 17l-5.25 2.8 1-5.9L3.5 9.75l5.9-.85L12 3.6z" />
      </svg>
    </button>
  );
}
