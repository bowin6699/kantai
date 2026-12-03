"use client";

/**
 * 路由切换后把页面滚回顶部。
 *
 * 背景（用户 m14979）：从已经向下滚动的联赛页点进 `/players/[id]` 时，
 * 偶尔会带着上一页的滚动位置进入详情页，球员头像顶到吸顶导航下面才跳回来。
 * Next App Router 默认会做 scroll-to-top，但在流式渲染/图片撑高布局时
 * 提交时机并不总是落在首帧，用户就能看到「先贴着导航、再跳上去」的闪烁。
 *
 * 这里补一层兜底：
 *   - 只在 pathname 变化时执行（`?season=` 这类查询参数切换不打断滚动）；
 *   - 用 layout effect，在浏览器绘制前就把滚动位置归零，避免可见的跳动；
 *   - 浏览器前进/后退（popstate）交给原生滚动恢复，不强行置顶；
 *   - 带锚点（#hash）的跳转交给浏览器定位；
 *   - 首次挂载不干预，保留刷新页面时的原生滚动恢复。
 */
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";

// SSR 阶段没有 DOM：服务端渲染时退回 useEffect，避免 React 的 useLayoutEffect 警告
const useIsoLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function RouteScrollTop() {
  const pathname = usePathname();
  const firstRun = useRef(true);
  const fromHistory = useRef(false);

  useEffect(() => {
    const onPop = () => {
      fromHistory.current = true;
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useIsoLayoutEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (fromHistory.current) {
      fromHistory.current = false;
      return;
    }
    if (window.location.hash) return;
    if (window.scrollY !== 0) {
      window.scrollTo(0, 0);
    }
  }, [pathname]);

  return null;
}
