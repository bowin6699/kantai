"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { teamLogo } from "@/lib/fotmob";

/**
 * 统一的队徽渲染。
 *
 * 兜底策略（为什么不是「浅灰圆 + 足球线稿」）：
 * 1. `/api/img` 对上游 4xx/空 body 的历史行为是回一张**透明底**的 SVG 占位且
 *    HTTP 200 —— `<img>` 认为它加载成功，`onError` 永远不触发，赛程行里就只剩
 *    一个看不见的空框（用户 2026-11-25 巡检反馈的「空白占位」）。
 *    现在队徽 URL 带 `nf=1`，代理对「图确实没有」回真 404（见 lib/fotmob.ts），
 *    于是这里能拿到 onError。
 * 2. SSR 阶段就失败过的 `<img>`，到 hydration 时错误事件已经过去了，React 挂
 *    onError 也等不到 → 用 ref 在挂载后检查 `complete && naturalWidth === 0` 补一刀。
 * 3. 失败占位改成「中性盾牌 + 队名首字」：低饱和底色按队名 hash 取，系统字体，
 *    深浅两套主题下都清晰可见，且绝不改动真实队徽本身的颜色。
 * 4. 列表复用 / 切日期 / 轮询刷新时 `teamId` / `src` 会变，失败态必须跟着重置，
 *    否则一次偶发失败会把同一位置的队徽永久留在占位态。
 */

/** 兜底色相池：低饱和、中性偏冷，避开红绿（站内红绿只用于赛果语义）。 */
const FALLBACK_HUES = [212, 262, 190, 32, 340, 160, 96, 8];

/** 盾牌路径（24×24 视口）：上宽下尖，比圆形更像「队徽」，小尺寸也认得出。 */
const SHIELD_PATH = "M12 1.7 22 5.3v8.2c0 5.2-3.9 8.9-10 10.8-6.1-1.9-10-5.6-10-10.8V5.3z";

function hashHue(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_HUES[Math.abs(hash) % FALLBACK_HUES.length];
}

/** 队名首字：英文取首字母大写，中文取首字；空名给一个中性点，保证任何情况下都不是空框。 */
function initialOf(name?: string): string {
  const first = Array.from((name ?? "").trim())[0];
  return first ? first.toUpperCase() : "·";
}

export function TeamCrest({
  teamId,
  name,
  size = 20,
  src,
  className,
}: {
  teamId: number | string;
  name?: string;
  size?: number;
  /** 上游直接给了完整 URL 时优先用它 */
  src?: string;
  className?: string;
}) {
  const ident = `${teamId}\u0000${src ?? ""}`;
  const baseSrc = src || teamLogo(teamId);
  // 只有走本站代理的 URL 能安全地加 cache-buster 重试；外部直链保持原样。
  const retryable = baseSrc.startsWith("/api/img?");

  /** stage: 0=正常, 1=已重试过, 2=放弃并显示占位 */
  const [failState, setFailState] = useState<{ ident: string; stage: 0 | 1 | 2 }>({
    ident,
    stage: 0,
  });
  // 列表复用：teamId / src 变了就重置，不能让上一次的失败态粘住。
  // 用 ident 对账而不是 useEffect，避免多渲染一帧旧状态。
  const stage = failState.ident === ident ? failState.stage : 0;
  const imgRef = useRef<HTMLImageElement | null>(null);
  const checkedRef = useRef("");

  const handleError = useCallback(() => {
    setFailState((prev) => {
      const current = prev.ident === ident ? prev.stage : 0;
      if (current === 0 && retryable) return { ident, stage: 1 };
      return { ident, stage: 2 };
    });
  }, [ident, retryable]);

  // hydration 前就失败的图片不会再触发 onError，挂载后主动查一次。
  useEffect(() => {
    if (checkedRef.current === ident) return;
    checkedRef.current = ident;
    const el = imgRef.current;
    if (stage === 0 && el && el.complete && el.naturalWidth === 0) handleError();
  }, [ident, stage, handleError]);

  if (stage >= 2) {
    const hue = hashHue(name || String(teamId));
    const initial = initialOf(name);
    return (
      <span
        aria-label={name ? `${name} 队徽占位` : "队徽占位"}
        role="img"
        data-crest-placeholder=""
        className={`grid shrink-0 place-items-center ${className ?? ""}`}
        style={{ width: size, height: size, color: "var(--fm-ink-2)" }}
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          aria-hidden
          style={{ display: "block" }}
        >
          <path
            d={SHIELD_PATH}
            fill={`hsl(${hue} 40% 55% / 0.2)`}
            stroke={`hsl(${hue} 32% 50% / 0.45)`}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <text
            x="12"
            y={size < 18 ? 15.4 : 15.2}
            textAnchor="middle"
            fontSize={size < 18 ? 10 : 10.5}
            fontWeight="700"
            fill="currentColor"
            style={{ fontFamily: "var(--font-sans)" }}
          >
            {initial}
          </text>
        </svg>
      </span>
    );
  }

  const imgSrc = stage === 1 && retryable ? `${baseSrc}&_r=1` : baseSrc;

  return (
    <img
      ref={imgRef}
      src={imgSrc}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      // 深色主题下给真实队徽一圈极轻的白色外发光（drop-shadow 只作用在轮廓外，
      // 不改图片像素颜色、不反相）：深色队徽/黑边队徽的边缘不再糊进深色背景。
      // 占位盾牌（上面的分支）不加。
      className={`shrink-0 object-contain dark:drop-shadow-[0_0_1.5px_rgba(255,255,255,0.32)] ${className ?? ""}`}
      style={{ width: size, height: size }}
      onError={handleError}
    />
  );
}
