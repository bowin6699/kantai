"use client";

import { useState } from "react";
import { playerImage } from "@/lib/fotmob";

/** 首字母字号：约为头像直径的 0.42，向下取到字号阶梯（10/12/13/14/15/16/20/24）上 */
const TYPE_STEPS = [10, 12, 13, 14, 15, 16, 20, 24];
function initialFontSize(size: number): number {
  const target = size * 0.42;
  return TYPE_STEPS.filter((s) => s <= target).pop() ?? TYPE_STEPS[0];
}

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
        className="hv-sm grid shrink-0 place-items-center rounded-full bg-hover font-semibold leading-none text-ink-3"
        style={{ width: size, height: size, fontSize: initialFontSize(size) }}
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
      className="hv-sm shrink-0 rounded-full bg-hover object-cover"
      style={{ width: size, height: size }}
    />
  );
}
