"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { leagueLogo } from "@/lib/fotmob";

/**
 * 联赛图标统一渲染（Round 32 P1-4）。
 *
 * 为什么需要它：
 * 1. 小联赛 / 老赛季的 `leaguelogo/<id>.png` 上游直接 403/404。`/api/img` 默认
 *    会把这种「图确实没有」换成一张**透明 200 SVG 占位** —— `<img>` 认为加载
 *    成功，`onError` 永远不触发，页面上只剩一个看不见的空白（用户 Round 32
 *    反馈的「联赛图标空白」）。
 * 2. 所以这里给 `leagueLogo(id)` 追加 `nf=1`（no-fallback）拿真实 404 失败信号。
 *    只在组件内追加、不改 `leagueLogo()` 全局行为：尚未接兜底的页面（搜索框、
 *    全部联赛等）保持原来的透明占位，不会突然出现裂图。
 * 3. SSR 阶段就失败的 `<img>` 到 hydration 时 error 事件已经过去，React 再挂
 *    `onError` 也等不到 → 挂载后用 ref 检查 `complete && naturalWidth === 0` 补一刀。
 * 4. 兜底占位：中性品牌圆底 + 极简足球线框（亮 #E8EEF5 / #647084，暗
 *    #222C3B / #8E9BAE），外框尺寸严格等于 `size`，圆底，绝不出现白圆圈/空框。
 * 5. 失败态按 `id` 重置：切联赛 / 翻页后重新尝试真实图片，一次偶发失败不会把
 *    同一位置的图标永久钉在占位态。
 */

/**
 * 足球线框几何（24×24 视口）：外圈 + 中心五边形 + 5 条**外弯**接缝。
 * 接缝用二次贝塞尔而不是直辐条 —— 直的辐条顶到外圈会读成「方向盘/舵轮」，
 * 弯一点才像足球拼块（已在 14/18/19/40px 及亮暗两色下截图比对过）。
 */
const OUTER_R = 8.5;
const PANEL_R = 4.1;
const SEAM_BEND = 16;
const BALL_ANGLES = [-90, -18, 54, 126, 198] as const;

function polar(r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [12 + r * Math.cos(rad), 12 + r * Math.sin(rad)];
}

const PANEL_POINTS = BALL_ANGLES.map((deg) =>
  polar(PANEL_R, deg)
    .map((n) => n.toFixed(2))
    .join(","),
).join(" ");

const BALL_SEAMS = BALL_ANGLES.map((deg) => {
  const [x1, y1] = polar(PANEL_R, deg);
  const [mx, my] = polar((PANEL_R + OUTER_R) / 2, deg + SEAM_BEND);
  const [x2, y2] = polar(OUTER_R, deg);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}Q${mx.toFixed(2)} ${my.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}).join("");

export function LeagueLogo({
  id,
  name,
  size = 18,
  className,
}: {
  id: number | string;
  name?: string;
  size?: number;
  className?: string;
}) {
  const ident = String(id);
  // `/api/img` 的默认兜底是透明 200，必须 nf=1 才有真实失败信号。
  const baseSrc = leagueLogo(id);
  const src =
    baseSrc.includes("/api/img?") && !baseSrc.includes("nf=1")
      ? `${baseSrc}&nf=1`
      : baseSrc;

  const [failed, setFailed] = useState<{ ident: string; failed: boolean }>({
    ident,
    failed: false,
  });
  // 用 ident 对账而不是 useEffect 重置：id 一变立刻回到「尝试真实图片」，
  // 避免多渲染一帧上一次 id 的失败占位。
  const isFailed = failed.ident === ident && failed.failed;
  const imgRef = useRef<HTMLImageElement | null>(null);
  const checkedRef = useRef("");

  const handleError = useCallback(() => {
    setFailed({ ident, failed: true });
  }, [ident]);

  // hydration 之前就 404 的图片不会再触发 onError，挂载后主动查一次。
  useEffect(() => {
    if (isFailed) return;
    if (checkedRef.current === ident) return;
    checkedRef.current = ident;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed({ ident, failed: true });
  }, [ident, isFailed]);

  if (isFailed) {
    // 线宽按显示尺寸微调；non-scaling-stroke 让细线在 14px 也是恒定 CSS px，
    // 不会随 viewBox 一起被缩成看不见的虚影。
    const stroke = size <= 16 ? 1.15 : size <= 24 ? 1.35 : 1.8;
    return (
      <span
        data-league-logo=""
        data-league-logo-fallback=""
        role="img"
        aria-label={name ? `${name} 联赛图标占位` : "联赛图标占位"}
        className={`inline-grid shrink-0 place-items-center rounded-full bg-[#E8EEF5] text-[#647084] dark:bg-[#222C3B] dark:text-[#8E9BAE] ${className ?? ""}`}
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          aria-hidden
          style={{ display: "block", color: "currentColor" }}
        >
          <circle
            cx="12"
            cy="12"
            r={OUTER_R}
            fill="none"
            stroke="currentColor"
            strokeWidth={stroke}
            vectorEffect="non-scaling-stroke"
          />
          <polygon
            points={PANEL_POINTS}
            fill="currentColor"
            fillOpacity="0.2"
            stroke="currentColor"
            strokeWidth={stroke}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={BALL_SEAMS}
            fill="none"
            stroke="currentColor"
            strokeWidth={stroke}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </span>
    );
  }

  return (
    <img
      ref={imgRef}
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      data-league-logo=""
      className={`shrink-0 object-contain ${className ?? ""}`}
      style={{ width: size, height: size }}
      onError={handleError}
    />
  );
}
