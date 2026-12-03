"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  canStartSwipe,
  clampIndicatorOffset,
  computeVelocityX,
  evaluateSwipeMove,
  isActiveHorizontalScroller,
  isIndicatorArmed,
  isSwipeTriggered,
  shouldShowIndicator,
} from "@/lib/tgSwipeBackPure";

/**
 * Telegram Mini App 桥接层（Round 36）
 *
 * 设计红线（非常重要）：
 * 1. 必须「严格」识别真实 Telegram Mini App 环境 —— 普通浏览器加载了
 *    telegram-web-app.js 之后 window.Telegram.WebApp 也会存在，只是
 *    initData 为空、platform === "unknown"。二者缺一即视为非 TG，直接 no-op。
 * 2. 所有副作用都发生在 useEffect 内（仅在浏览器执行），SSR 输出始终为 null，
 *    不写任何 DOM/样式/主题，因此普通浏览器的 TTFB、DOM 结构与主题零变化。
 * 3. SDK 由 layout.tsx 以 next/script strategy="afterInteractive" 异步加载，
 *    可能比本组件挂载更晚，所以这里做有限次轮询等待。
 * 4. BackButton 的 onClick 必须配对 offClick，避免切路由后点一次连退多页。
 */

type TgBackButton = {
  show?: () => void;
  hide?: () => void;
  onClick?: (cb: () => void) => void;
  offClick?: (cb: () => void) => void;
};

type TgWebApp = {
  initData?: string;
  platform?: string;
  colorScheme?: "light" | "dark";
  safeAreaInset?: { bottom?: number };
  contentSafeAreaInset?: { bottom?: number };
  ready?: () => void;
  expand?: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  BackButton?: TgBackButton;
  onEvent?: (event: string, cb: () => void) => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

/** 站点亮/暗主题的取色（与需求给定的「看台」亮/暗配色一致） */
const TG_COLORS = {
  light: { header: "#FFFFFF", background: "#F5F7FA" },
  dark: { header: "#171D26", background: "#0F131A" },
} as const;

const THEME_STORAGE_KEY = "fm-theme";
const SDK_WAIT_INTERVAL_MS = 150;
const SDK_WAIT_MAX_TRIES = 40; // 最多等 6s

function getTg(): TgWebApp | undefined {
  return window.Telegram?.WebApp;
}

function isTelegramMiniApp(tg: TgWebApp | undefined): tg is TgWebApp {
  if (!tg) return false;
  return Boolean(tg.initData || (tg.platform && tg.platform !== "unknown"));
}

function currentIsDark(): boolean {
  return document.documentElement.classList.contains("dark");
}

function applyTgColors(tg: TgWebApp): void {
  const palette = currentIsDark() ? TG_COLORS.dark : TG_COLORS.light;
  try {
    tg.setHeaderColor?.(palette.header);
  } catch {
    /* 旧版客户端不支持，忽略 */
  }
  try {
    tg.setBackgroundColor?.(palette.background);
  } catch {
    /* 旧版客户端不支持，忽略 */
  }
}

/**
 * 底部安全区：iOS WebView 里 env(safe-area-inset-bottom) 可能为 0（站点 viewport
 * 没有 viewportFit=cover），因此读取 Telegram 提供的实际安全区高度写进 CSS 变量，
 * 让 BottomNav 与 body 的底部留白在 TG 内正确避让 Home Indicator / 手势条。
 */
function applySafeArea(tg: TgWebApp): void {
  try {
    const bottom = Math.max(
      0,
      Math.round(tg.contentSafeAreaInset?.bottom ?? tg.safeAreaInset?.bottom ?? 0)
    );
    document.documentElement.style.setProperty("--tg-safe-bottom", `${bottom}px`);
  } catch {
    /* noop */
  }
}

function requestInitialTheme(tg: TgWebApp): void {
  try {
    // 用户已经在站内选过主题 → 一律不覆盖
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return;
    const scheme = tg.colorScheme;
    if (scheme !== "light" && scheme !== "dark") return;

    // 单链路写入：派发事件，由 ThemeProvider 统一改 React 状态 + class + storage，
    // 避免桥接层直写导致 TopNav 图标 / 设置页分段控件与真实主题不同步。
    const fire = () => {
      try {
        window.dispatchEvent(new CustomEvent("of-theme-request", { detail: scheme }));
      } catch {
        /* noop */
      }
    };
    fire();
    // ThemeProvider 的监听器可能比 SDK 就绪稍晚挂载，补发一次（幂等）
    window.setTimeout(fire, 150);
  } catch {
    /* localStorage 不可用则保持站点默认主题 */
  }
}

/** 导航前清理媒体：暂停站内集锦播放并退出 Android 原生全屏，避免切页残留/黑屏 */
function releaseMediaBeforeBack(): void {
  try {
    document.querySelectorAll<HTMLVideoElement>('video[data-hl-video="1"]').forEach((video) => {
      try {
        if (!video.paused) video.pause();
      } catch {
        /* noop */
      }
      const fullscreenVideo = video as HTMLVideoElement & {
        webkitDisplayingFullscreen?: boolean;
        webkitExitFullscreen?: () => void;
      };
      try {
        if (fullscreenVideo.webkitDisplayingFullscreen) fullscreenVideo.webkitExitFullscreen?.();
      } catch {
        /* noop */
      }
    });
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
  } catch {
    /* noop */
  }
}

/** tab 子路由的规范父页（深链进入时优先回到父页，而不是直接回首页） */
const TAB_PARENT_ROUTES: Array<[RegExp, string]> = [
  [/^\/teams\/(\d+)\/[^/]+$/, "/teams/$1/overview"],
  [/^\/leagues\/(\d+)\/[^/]+$/, "/leagues/$1/overview"],
  [/^\/players\/(\d+)\/[^/]+$/, "/players/$1/overview"],
  [/^\/match\/(\d+)\/[^/]+$/, "/match/$1/summary"],
];

function parentRouteOf(pathname: string): string | null {
  for (const [pattern, template] of TAB_PARENT_ROUTES) {
    const match = pathname.match(pattern);
    if (!match) continue;
    const candidate = template.replace("$1", match[1]);
    if (candidate !== pathname) return candidate;
  }
  return null;
}

/**
 * 左边缘右滑防冲突：从 touchstart 目标向上找「正在使用中的横向滚动容器」。
 * 命中日期条 / TabsBar / 数据表格时，把滑动交还给容器自身，避免误触发返回。
 */
function hasActiveHorizontalScrollAncestor(target: EventTarget | null): boolean {
  let el: Element | null = target instanceof Element ? target : null;
  while (el && el !== document.documentElement) {
    if (isActiveHorizontalScroller(el.scrollWidth, el.clientWidth, el.scrollLeft)) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * 视频原生控制条 / 全屏弹窗 / 滑杆自己消费横向拖拽：左边缘起滑一律交还原交互，
 * 避免与返回手势争抢触摸（如视频进度拖动、弹窗内滚动）。
 */
function isExcludedGestureTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'video, [role="dialog"], [data-slot="dialog-overlay"], input[type="range"], [role="slider"]'
    )
  );
}

export function TelegramMiniAppBridge() {
  const pathname = usePathname();
  const router = useRouter();
  const tgRef = useRef<TgWebApp | null>(null);
  const pathnameRef = useRef(pathname);
  const handlerRef = useRef<(() => void) | null>(null);
  /** 站内前进深度：只在内部导航时累加，popstate 时递减（比 history.length 可靠） */
  const depthRef = useRef(0);
  const lastPathRef = useRef<string | null>(null);
  /** 是否已确认真实 TG 环境（普通浏览器恒为 false：不挂监听、不渲染 DOM） */
  const [tgActive, setTgActive] = useState(false);
  /** 右滑跟手指示器：仅 TG 拖拽中可见 */
  const [indicator, setIndicator] = useState<{
    visible: boolean;
    offset: number;
    armed: boolean;
    path: string;
  }>({ visible: false, offset: 0, armed: false, path: "" });
  /** 当前左边缘右滑手势状态（进行中才有值） */
  const gestureRef = useRef<{
    tracking: boolean;
    startX: number;
    startY: number;
    startT: number;
    locked: boolean;
    dx: number;
  } | null>(null);

  /**
   * 统一的「返回上一页」入口：原生 BackButton 与左边缘右滑手势共用同一份逻辑
   * （含媒体暂停、栈深度判断、深链父页规范化兜底），保证两种返回体验完全一致。
   */
  const goBack = useCallback(() => {
    const currentPath = pathnameRef.current;
    releaseMediaBeforeBack();
    try {
      if (depthRef.current > 0) {
        router.back();
        return;
      }
      // 深链直达 tab 子路由：先规范到父页（replace 不新增历史），再按一次回首页
      const parent = parentRouteOf(currentPath);
      if (parent) {
        router.replace(parent);
        return;
      }
      router.push("/");
    } catch {
      router.push("/");
    }
  }, [router]);

  /** 绑定/重绑原生返回键：先 offClick 旧 handler，再按当前路由 show/hide */
  const bindBackButton = useCallback(() => {
    // 统一返回入口先登记：即使老客户端没有 BackButton，手势也能复用同一逻辑
    handlerRef.current = goBack;

    const back = tgRef.current?.BackButton;
    if (!back) return;

    try {
      back.offClick?.(goBack);
    } catch {
      /* noop */
    }

    try {
      if (pathnameRef.current === "/") {
        back.hide?.();
      } else {
        back.onClick?.(goBack);
        back.show?.();
      }
    } catch {
      /* noop */
    }
  }, [goBack]);

  // 1) 等待 SDK 就绪 → 严格判定环境 → 只对真实 TG 环境初始化
  useEffect(() => {
    let tries = 0;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const tryInit = (): boolean => {
      const tg = getTg();
      if (!isTelegramMiniApp(tg)) return false;

      tgRef.current = tg;
      document.documentElement.setAttribute("data-tg-webapp", "1");

      requestInitialTheme(tg);
      applySafeArea(tg);

      // 原生全屏展开 + 防下滑误关（全部可选链 + try/catch，兼容旧客户端）
      try {
        tg.ready?.();
      } catch {
        /* noop */
      }
      try {
        tg.expand?.();
      } catch {
        /* noop */
      }
      try {
        tg.disableVerticalSwipes?.();
      } catch {
        /* noop */
      }

      applyTgColors(tg);

      // TG 客户端切换日夜主题时：站点主题仅在「用户未手动选过」时跟随，
      // 顶栏/背景色始终跟随站点当前主题重新同步；安全区随视口变化更新。
      try {
        tg.onEvent?.("themeChanged", () => {
          requestInitialTheme(tg);
          applyTgColors(tg);
        });
      } catch {
        /* 旧版客户端无 onEvent，忽略 */
      }
      try {
        tg.onEvent?.("viewportChanged", () => applySafeArea(tg));
      } catch {
        /* noop */
      }

      bindBackButton();
      // 确认 TG 环境后才允许挂载触摸监听与跟手指示器（普通浏览器恒不触发）
      setTgActive(true);
      return true;
    };

    if (!tryInit()) {
      timer = setInterval(() => {
        tries += 1;
        if (cancelled || tryInit() || tries >= SDK_WAIT_MAX_TRIES) {
          if (timer) clearInterval(timer);
          timer = null;
        }
      }, SDK_WAIT_INTERVAL_MS);
    }

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      const back = tgRef.current?.BackButton;
      const handler = handlerRef.current;
      if (back && handler) {
        try {
          back.offClick?.(handler);
        } catch {
          /* noop */
        }
      }
    };
  }, [bindBackButton]);

  // 2) 左边缘右滑返回手势（Round 39）：仅真实 TG 环境挂载；普通浏览器 0 监听、0 DOM
  useEffect(() => {
    if (!tgActive) return;

    const reset = () => {
      gestureRef.current = null;
      setIndicator((prev) =>
        prev.visible || prev.offset !== 0 || prev.armed
          ? { visible: false, offset: 0, armed: false, path: prev.path }
          : prev
      );
    };
    const isSubpage = () => pathnameRef.current !== "/";

    const onTouchStart = (event: TouchEvent) => {
      // 多指触摸不接管
      if (event.touches.length !== 1) {
        reset();
        return;
      }
      const touch = event.touches[0];
      // 首页 / 非左边缘 / 多指 → 不接管（纯函数起滑门槛）
      if (
        !canStartSwipe({
          isSubpage: isSubpage(),
          startX: touch.clientX,
          pointerCount: event.touches.length,
        })
      ) {
        reset();
        return;
      }
      // 日期条 / TabsBar / 数据表格等横向滚动容器内的滑动交还给容器
      if (hasActiveHorizontalScrollAncestor(event.target)) {
        reset();
        return;
      }
      // 视频进度条 / 全屏弹窗 / 滑杆等交互自己消费横向拖拽，不接管
      if (isExcludedGestureTarget(event.target)) {
        reset();
        return;
      }
      gestureRef.current = {
        tracking: true,
        startX: touch.clientX,
        startY: touch.clientY,
        startT: performance.now(),
        locked: false,
        dx: 0,
      };
    };

    const onTouchMove = (event: TouchEvent) => {
      const gesture = gestureRef.current;
      if (!gesture?.tracking) return;
      if (event.touches.length !== 1) {
        reset();
        return;
      }
      const touch = event.touches[0];
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;
      const move = evaluateSwipeMove(dx, dy, gesture.locked);
      if (move.abandon) {
        reset();
        return;
      }
      gesture.locked = gesture.locked || move.lockHorizontal;
      gesture.dx = dx;
      setIndicator({
        visible: shouldShowIndicator(dx),
        offset: clampIndicatorOffset(dx),
        armed: isIndicatorArmed(dx),
        path: pathnameRef.current,
      });
      // 已锁定水平右滑：阻止页面横向回弹/滚动，保证跟手
      if (gesture.locked && event.cancelable) event.preventDefault();
    };

    const onTouchEnd = () => {
      const gesture = gestureRef.current;
      if (!gesture?.tracking) {
        reset();
        return;
      }
      const dx = gesture.dx;
      const velocityX = computeVelocityX(dx, performance.now() - gesture.startT);
      // 与原生 BackButton 完全一致：首页永不触发；直接复用同一返回 handler
      const triggered = gesture.locked && isSubpage() && isSwipeTriggered(dx, velocityX);
      reset();
      if (!triggered) return;
      try {
        handlerRef.current?.();
      } catch {
        /* noop */
      }
    };

    const onTouchCancel = () => reset();

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    document.addEventListener("touchcancel", onTouchCancel, { passive: true });

    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
      document.removeEventListener("touchcancel", onTouchCancel);
      reset();
    };
  }, [tgActive]);

  // 3) 主题联动：监听 <html class="dark"> 的变化，同步 Telegram 顶栏/背景色
  useEffect(() => {
    const tg = tgRef.current;
    if (!tg) return;
    const html = document.documentElement;
    const observer = new MutationObserver(() => applyTgColors(tg));
    observer.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  // 4) 站内导航深度 + 路由变化时重绑返回键（并取消进行中的手势，避免跨页误触发）
  useEffect(() => {
    pathnameRef.current = pathname;
    if (lastPathRef.current === null) {
      lastPathRef.current = pathname;
    } else if (lastPathRef.current !== pathname) {
      depthRef.current += 1;
      lastPathRef.current = pathname;
    }
    bindBackButton();
    gestureRef.current = null;
  }, [pathname, bindBackButton]);

  // 浏览器/系统返回（含 TG 客户端手势）时递减内部深度
  useEffect(() => {
    const onPop = () => {
      depthRef.current = Math.max(0, depthRef.current - 1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // 普通浏览器：不渲染任何东西，也不产生任何 DOM 改动 / 触摸监听
  if (!tgActive || !indicator.visible || indicator.path !== pathname) return null;

  // 仅 TG 激活拖拽且 dx > 12 时渲染：屏幕左侧居中的半透明左箭头胶囊
  // fixed left-0 + 位移夹断 0~56px + pointer-events-none，390px 下零横向溢出
  return (
    <div
      aria-hidden="true"
      data-tg-swipe-indicator="1"
      className="pointer-events-none fixed left-0 top-1/2 z-[80] select-none"
      style={{ transform: `translate3d(${indicator.offset}px, -50%, 0)` }}
    >
      <div
        className="flex h-11 w-9 items-center justify-center rounded-r-full border border-l-0 shadow-lg"
        style={{
          background: "color-mix(in srgb, var(--fm-card) 88%, transparent)",
          borderColor: "color-mix(in srgb, var(--fm-line) 80%, transparent)",
          backdropFilter: "blur(4px)",
          WebkitBackdropFilter: "blur(4px)",
          opacity: indicator.armed ? 1 : 0.82,
        }}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          style={{ stroke: "var(--fm-ink)" }}
          strokeWidth={indicator.armed ? 2.8 : 2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </div>
    </div>
  );
}
