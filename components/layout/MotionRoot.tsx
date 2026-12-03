"use client";

import { useEffect } from "react";

/**
 * 全站滚动渐显调度器（一个组件管所有 [data-reveal] 节点）。
 *
 * 为什么不在每个页面各挂一个 hook：
 * 1) 大多数页面是 Server Component，挂 hook 就得整页下沉成客户端组件；
 * 2) 一个 IntersectionObserver 比 N 个便宜，滚动时不会触发大量回调；
 * 3) 客户端拉取出来的列表（新闻、搜索、数据榜）在首屏之后才插入 DOM，
 *    用 MutationObserver 兜住，新节点同样能渐显。
 *
 * 内容可见性：初始隐藏态由 `.js [data-reveal]` 控制（见 globals.css），
 * 只有 JS 真正跑起来才会隐藏元素；脚本失败时内容照常可见。
 */
export function MotionRoot() {
  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

    let io: IntersectionObserver | null = null;
    let mo: MutationObserver | null = null;

    const showAll = () => {
      document.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
        el.dataset.inview = "true";
      });
    };

    const observe = () => {
      if (!io) return;
      document.querySelectorAll<HTMLElement>("[data-reveal]:not([data-inview])").forEach((el) => {
        io!.observe(el);
      });
    };

    if (reduce.matches) {
      showAll();
      return;
    }

    io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          el.dataset.inview = "true";
          io?.unobserve(el);
        }
      },
      // 底部提前 8% 触发，滚到元素时动画已经走完，不会有「卡一下再出现」的感觉
      { rootMargin: "0px 0px -8% 0px", threshold: 0.06 },
    );

    observe();

    // 后续插入的节点（异步列表、筛选结果）也要能渐显
    mo = new MutationObserver(() => observe());
    mo.observe(document.body, { childList: true, subtree: true });

    const onReduceChange = () => {
      if (reduce.matches) {
        mo?.disconnect();
        io?.disconnect();
        showAll();
      }
    };
    reduce.addEventListener("change", onReduceChange);

    // 主题/字号切换后布局会变，重新观察一次，避免节点已经滚出视口却没触发
    const onResize = () => observe();
    window.addEventListener("resize", onResize, { passive: true });

    return () => {
      reduce.removeEventListener("change", onReduceChange);
      window.removeEventListener("resize", onResize);
      mo?.disconnect();
      io?.disconnect();
      root.removeAttribute("data-reveal-ready");
    };
  }, []);

  return null;
}
