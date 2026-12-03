"use client";

import { useState } from "react";
import { playerImage } from "@/lib/fotmob";

/**
 * 球员头像。上游已改用 `playerimages/{id}.png`（旧的 `pictures/players/100x100/*.png` 整站 403），
 * 所以加载失败时降级为「姓名首字母 + 圆形色块」，不留破图。
 */
export function PlayerAvatar({
  id,
  name,
  size = 26,
}: {
  id: number | string;
  name?: string | null;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const initial = (name ?? "?").trim().charAt(0).toUpperCase() || "?";

  if (failed) {
    return (
      <span
        aria-hidden
        className="hv-sm grid shrink-0 place-items-center rounded-full font-semibold leading-none"
        style={{
          width: size,
          height: size,
          background: "var(--fm-hover)",
          color: "var(--fm-ink-3)",
          fontSize: Math.max(10, Math.round(size * 0.42)),
        }}
      >
        {initial}
      </span>
    );
  }

  return (
    <img
      src={playerImage(id)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className="hv-sm shrink-0 rounded-full object-cover"
      style={{ width: size, height: size, background: "var(--fm-hover)" }}
    />
  );
}
