"use client";

import { useEffect, useRef } from "react";

/**
 * 数字滚动计数（只用于「展示型」数字：首页今日场次、数据榜大数字）。
 * 注意：SSR 输出的是最终值，动画在客户端挂载后才开始，
 * 因此爬虫、无 JS 环境、以及门禁脚本读到的都是正确数字。
 */
export function CountUp({
  value,
  duration = 900,
  className,
}: {
  value: number;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!Number.isFinite(value) || value <= 0) return;

    const start = performance.now();
    let raf = 0;
    const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);

    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      el.textContent = String(Math.round(easeOut(p) * value));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return (
    <span ref={ref} className={className}>
      {value}
    </span>
  );
}
