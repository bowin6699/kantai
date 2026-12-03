"use client";

import { useEffect, useRef } from "react";

/**
 * 数字滚动计数（通用版）：输入是最终展示文本，例如 "58%"、"7.7"、"131,540"。
 *
 * 设计取舍：
 * - SSR 输出最终文本，客户端挂载后才从 0 滚到目标值 —— 爬虫、无 JS、门禁读到的都是正确数字。
 * - 只处理「纯数字 + 可选后缀」；"1/3"、"+"、"—" 这类原样输出，避免把内容动画坏。
 * - 尊重 prefers-reduced-motion：直接显示最终值。
 */
export function CountNum({
  text,
  className,
  // 220ms：切到数据页时数字很快落定，不让人等动画（用户要求 200–300ms）
  duration = 220,
}: {
  text: string;
  className?: string;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const match = /^(-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?)([\s\S]*)$/.exec(text);
    if (!match) return;
    const raw = match[1].replace(/,/g, "");
    const target = Number(raw);
    if (!Number.isFinite(target) || target === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const decimals = (raw.split(".")[1] ?? "").length;
    const suffix = match[2] ?? "";
    const grouped = match[1].includes(",");
    const fmt = (n: number) => {
      const fixed = decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));
      if (!grouped) return fixed;
      const [head, tail] = fixed.split(".");
      const withComma = head.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      return tail ? `${withComma}.${tail}` : withComma;
    };

    const start = performance.now();
    let raf = 0;
    const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      el.textContent = fmt(target * easeOut(p)) + suffix;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, duration]);

  return (
    <span ref={ref} className={className}>
      {text}
    </span>
  );
}
