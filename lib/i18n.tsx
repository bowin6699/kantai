"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { D, type Lang } from "@/lib/i18nDict";

export type { Lang } from "@/lib/i18nDict";

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: keyof typeof D | string) => string;
  toggle: () => void;
}

const I18nCtx = createContext<Ctx>({
  lang: "zh",
  setLang: () => {},
  t: (k) => String(k),
  toggle: () => {},
});

export function I18nProvider({
  children,
  initialLang = "zh",
}: {
  children: React.ReactNode;
  /** 服务端从 cookie 读到的语言，首屏与服务端渲染保持一致，避免水合后整页跳语言 */
  initialLang?: Lang;
}) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    // 首屏语言以服务端给的 initialLang 为准；localStorage 仅做旧版本兜底迁移
    const saved = localStorage.getItem("fm-lang") as Lang | null;
    if (saved && saved !== initialLang) {
      localStorage.setItem("fm-lang", initialLang);
    }
  }, [initialLang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem("fm-lang", l);
    // 记到 cookie，供后续「按语言渲染服务端文案」的版本复用；当前不从服务端读，避免全站退化为动态渲染
    document.cookie = `fm-lang=${l}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = l === "zh" ? "zh-CN" : "en";
  }, []);

  const t = useCallback(
    (key: string) => {
      const e = D[key];
      return e ? e[lang] : key;
    },
    [lang],
  );

  const toggle = useCallback(
    () => setLang(lang === "zh" ? "en" : "zh"),
    [lang, setLang],
  );

  const value = useMemo(() => ({ lang, setLang, t, toggle }), [lang, setLang, t, toggle]);
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export const useI18n = () => useContext(I18nCtx);
