"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";

const ThemeCtx = createContext<{
  theme: Theme;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
}>({ theme: "light", setTheme: () => {}, toggleTheme: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("light");

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    try {
      localStorage.setItem("fm-theme", t);
    } catch {
      /* 隐私模式等场景忽略 */
    }
    document.documentElement.classList.toggle("dark", t === "dark");
  }, []);

  const toggleTheme = useCallback(
    () => setTheme(theme === "light" ? "dark" : "light"),
    [setTheme, theme]
  );

  // 挂载后读 localStorage / 系统偏好决定初始主题。
  // 主题只能在客户端读取，服务端首帧恒为 light（避免 hydration 不匹配），
  // 因此这里必须允许在 effect 内同步 setState。
  useEffect(() => {
    const saved = localStorage.getItem("fm-theme") as Theme | null;
    const initial: Theme =
      saved === "dark" || saved === "light"
        ? saved
        : window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 见上方注释：SSR 无法预知主题，必须在挂载后同步
    setThemeState(initial);
    document.documentElement.classList.toggle("dark", initial === "dark");
  }, []);

  // Telegram Mini App 桥接层通过该事件请求「首次进入时按 tg.colorScheme 初始化主题」。
  // 桥接层不直接写 localStorage/class，ThemeProvider 是唯一写入方，
  // 保证 React 状态、<html class="dark"> 与 localStorage 三者一致。
  useEffect(() => {
    const onThemeRequest = (event: Event) => {
      const next = (event as CustomEvent<unknown>).detail;
      if (next === "light" || next === "dark") setTheme(next);
    };
    window.addEventListener("of-theme-request", onThemeRequest);
    return () => window.removeEventListener("of-theme-request", onThemeRequest);
  }, [setTheme]);

  return (
    <ThemeCtx.Provider value={{ theme, setTheme, toggleTheme }}>{children}</ThemeCtx.Provider>
  );
}

export const useTheme = () => useContext(ThemeCtx);
