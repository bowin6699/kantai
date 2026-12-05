"use client";

import { useState } from "react";

/**
 * 新闻列表封面图。
 *
 * 上游封面（尤其是第三方媒体）经常 403/404，<img> 会露出浏览器的破图图标。
 * 这里做三件事：
 * - 加载成功才淡入（避免白闪）；
 * - 加载失败切到统一占位（浅灰底 + 足球线稿），不出现破图；
 * - 占位尺寸与外层 16:9 容器一致，不会造成卡片高度跳动。
 */
export function NewsThumb({
  src,
  eager = false,
  className = "",
}: {
  src: string;
  eager?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  if (!src || failed) {
    return (
      <div
        data-news-thumb-placeholder=""
        aria-hidden
        className="grid h-full w-full place-items-center"
        style={{ background: "var(--fm-hover)", color: "var(--fm-ink-4)" }}
      >
        <svg
          width="30"
          height="30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.4l3.2 2.3-1.2 3.7h-4L8.8 9.7z" />
          <path d="M12 3v4.4M20.3 9.4l-5.1.3M17.6 19.6l-3.6-3.5M6.4 19.6l3.6-3.5M3.7 9.4l5.1.3" />
        </svg>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      loading={eager ? "eager" : "lazy"}
      onError={() => setFailed(true)}
      onLoad={() => setLoaded(true)}
      data-news-thumb=""
      // Tailwind 4 的 scale-* 写的是独立 scale 属性，过渡要列 scale 而不是 transform；减少动画时不放大
      className={`h-full w-full object-cover transition-[scale,opacity] duration-[var(--dur-4)] motion-safe:group-hover:scale-[1.03] ${
        loaded ? "opacity-100" : "opacity-0"
      } ${className}`}
    />
  );
}
