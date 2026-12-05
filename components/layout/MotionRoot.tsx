"use client";

import { useEffect } from "react";

/** react-dom 19 的 Fiber 标记位：Placement(2) | Hydrating(4096)，与其 getNearestMountedFiber 的判断一致 */
const PENDING_FLAGS = 2 | 4096;
/** 兜底：节点迟迟判断不出已水合时（例如 React 内部实现变化），最多等这么久就直接渐显，内容优先 */
const MAX_WAIT_MS = 3000;
const RETRY_MS = 100;

type FiberLike = { alternate: unknown; flags: number; return: FiberLike | null; tag: number };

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
 * 减少动态效果时 CSS 直接让 [data-reveal] 可见，这里不再打标记。
 *
 * 水合安全：带 loading.tsx 的页面（联赛、球队等）正文在 Suspense 边界里流式到达，
 * 比根布局晚水合。若在 React 水合该节点之前就写入 data-inview，React 会报
 * 「服务端 HTML 多了 data-inview 属性」。所以只给 React 已经提交（水合完成）的节点打标记，
 * 还没水合的先排队，每 100ms 复查一次。
 */
export function MotionRoot() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

    let io: IntersectionObserver | null = null;
    let mo: MutationObserver | null = null;
    let timer = 0;
    /** 已进视口、等水合完成的节点 → 首次排队时间 */
    const waiting = new Map<HTMLElement, number>();

    // React 挂在 DOM 节点上的 Fiber 属性名（__reactFiber$ + 随机串）；body 由根布局渲染，此刻必已水合
    const fiberKey = Object.keys(document.body).find((k) => k.startsWith("__reactFiber$"));
    const isCommitted = (el: Element): boolean => {
      if (!fiberKey) return true;
      const fiber = (el as unknown as Record<string, FiberLike | undefined>)[fiberKey];
      if (!fiber) return false; // React 还没认领这个服务端节点
      let mounted: FiberLike | null = fiber;
      let node: FiberLike = fiber;
      let next: FiberLike | null = fiber;
      while (next && !next.alternate) {
        node = next;
        if (node.flags & PENDING_FLAGS) mounted = node.return;
        next = node.return;
      }
      while (node.return) node = node.return;
      return node.tag === 3 && mounted === fiber;
    };
    // 自检：判断不出 body 已水合，说明内部实现变了，退回原来的「立即打标记」
    const canDetect = Boolean(fiberKey) && isCommitted(document.body);

    const reveal = (el: HTMLElement) => {
      el.dataset.inview = "true";
    };

    const flush = () => {
      timer = 0;
      const now = performance.now();
      for (const [el, since] of waiting) {
        if (!el.isConnected) waiting.delete(el);
        else if (isCommitted(el) || now - since > MAX_WAIT_MS) {
          waiting.delete(el);
          reveal(el);
        }
      }
      if (waiting.size) timer = window.setTimeout(flush, RETRY_MS);
    };

    const markInview = (el: HTMLElement) => {
      if (el.dataset.inview === "true") return;
      if (!canDetect || isCommitted(el)) {
        reveal(el);
        return;
      }
      if (!waiting.has(el)) waiting.set(el, performance.now());
      if (!timer) timer = window.setTimeout(flush, RETRY_MS);
    };

    const observe = () => {
      if (!io) return;
      document.querySelectorAll<HTMLElement>("[data-reveal]:not([data-inview])").forEach((el) => {
        io!.observe(el);
      });
    };

    const start = () => {
      if (io) return;
      io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const el = entry.target as HTMLElement;
            io?.unobserve(el);
            markInview(el);
          }
        },
        // 底部提前 8% 触发，滚到元素时动画已经走完，不会有「卡一下再出现」的感觉。
        // 阈值必须是 0：移动端首页的整列包裹高约 1 万像素，0.06 意味着要露出 600+px
        // 才触发（首屏只露出 591px，正好卡在阈值下 → 整页停在隐藏态，2026-12-05 线上回归）。
        { rootMargin: "0px 0px -8% 0px", threshold: 0 },
      );
      observe();
      // 后续插入的节点（异步列表、筛选结果）也要能渐显
      mo = new MutationObserver(() => observe());
      mo.observe(document.body, { childList: true, subtree: true });
    };

    const stop = () => {
      mo?.disconnect();
      io?.disconnect();
      mo = null;
      io = null;
      window.clearTimeout(timer);
      timer = 0;
      waiting.clear();
    };

    if (!reduce.matches) start();

    const onReduceChange = () => (reduce.matches ? stop() : start());
    reduce.addEventListener("change", onReduceChange);

    // 主题/字号切换后布局会变，重新观察一次，避免节点已经滚出视口却没触发
    const onResize = () => observe();
    window.addEventListener("resize", onResize, { passive: true });

    return () => {
      reduce.removeEventListener("change", onReduceChange);
      window.removeEventListener("resize", onResize);
      stop();
    };
  }, []);

  return null;
}
