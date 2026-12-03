"use client";

import { useFavourites, type FavKind } from "@/lib/favourites";

export function FavStar({
  kind,
  id,
  name,
  size = 18,
}: {
  kind: FavKind;
  id: number;
  name: string;
  size?: number;
}) {
  const { isFav, toggle } = useFavourites();
  const on = isFav(kind, id);

  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle({ kind, id, name });
      }}
      aria-label={on ? "取消关注" : "关注"}
      title={on ? "取消关注" : "关注"}
      className="hv-sm grid place-items-center rounded-full p-1 transition-transform active:scale-90"
      style={{ color: on ? "var(--gold)" : "var(--fm-ink-4)" }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={on ? "currentColor" : "none"}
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
