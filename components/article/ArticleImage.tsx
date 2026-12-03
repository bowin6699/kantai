"use client";

import { useState } from "react";

import { remoteImg } from "@/lib/imgSrc";

/**
 * 文章配图（客户端组件）。
 *
 * 图片走 `remoteImg()` 的同源代理；不在放行名单里的主机返回空串，直接不渲染。
 * 加载失败时不用破图：封面整块隐藏，正文配图退化成同尺寸的浅灰占位块，
 * 避免正文因一张死链图片出现空洞或跳版。
 */
export function ArticleImage({
  src,
  alt = "",
  variant = "body",
}: {
  src: string;
  alt?: string;
  /** cover：标题下封面；body：正文内 16:9 配图。 */
  variant?: "cover" | "body";
}) {
  const [failed, setFailed] = useState(false);
  const proxied = remoteImg(src);

  if (!proxied || failed) {
    if (variant === "cover") return null;
    return (
      <div
        className="my-6 aspect-[16/9] w-full rounded-[12px]"
        style={{ background: "var(--fm-line-soft)" }}
        aria-hidden="true"
      />
    );
  }

  if (variant === "cover") {
    return (
      <img
        src={proxied}
        alt={alt}
        className="mt-4 w-full rounded-[12px] object-cover"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div className="my-6 aspect-[16/9] w-full overflow-hidden rounded-[12px]">
      <img
        src={proxied}
        alt={alt}
        className="h-full w-full object-cover"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
}
