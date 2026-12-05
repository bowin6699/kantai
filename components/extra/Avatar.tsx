"use client";

import { useState } from "react";

function initialsOf(name: string, max = 2): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, max).toUpperCase();
  return parts
    .slice(0, max)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

/** 首字母字号：边长的约 36%，吸附到最近的字号档位（10/12/13/14/16/20/24）。 */
const INITIAL_SIZES = [10, 12, 13, 14, 16, 20, 24] as const;
function initialFontSize(size: number): number {
  const ideal = size * 0.36;
  return INITIAL_SIZES.reduce((best, s) =>
    Math.abs(s - ideal) < Math.abs(best - ideal) ? s : best,
  );
}

/**
 * 带降级的头像/队徽。
 * images.fotmob.com 现在会对部分环境返回 403，所以加载失败时退化成首字母圆块，
 * 不让页面上出现破图。
 */
export function Avatar({
  src,
  name,
  size = 30,
  shape = "circle",
  className = "",
}: {
  src?: string | null;
  name: string;
  size?: number;
  shape?: "circle" | "square";
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const radius = shape === "circle" ? 999 : Math.max(4, Math.round(size * 0.22));
  const box = {
    width: size,
    height: size,
    borderRadius: radius,
    flexShrink: 0,
  } as const;

  if (!src || failed) {
    return (
      <span
        aria-hidden
        className={`hv-sm grid place-items-center font-semibold ${className}`}
        style={{
          ...box,
          background: "var(--fm-hover)",
          color: "var(--fm-ink-2)",
          fontSize: initialFontSize(size),
          fontWeight: "var(--fw-bold)",
          letterSpacing: "0.02em",
          lineHeight: 1,
        }}
      >
        {initialsOf(name, size >= 34 ? 2 : 1)}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`hv-sm object-cover ${className}`}
      style={box}
    />
  );
}
