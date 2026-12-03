"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";

/**
 * 全站字号档位。
 *
 * 站内字号是 px 写的（`fs-16`），改 `html { font-size }` 不会缩放它们，
 * 所以这里用 `zoom`（Chromium / Safari / Firefox 126+ 都支持）整体缩放，
 * 效果等同于浏览器缩放：字变大、布局按比例收窄并自然重排。
 *
 * 档位用「基准字号」表述（16px = 当前线上），值存 localStorage，首屏由
 * `app/layout.tsx` 里的内联脚本在绘制前套用，避免闪一下再跳。
 */

export const FONT_STEPS = [
  { px: 14, fs: 0.875, zh: "小", en: "Small" },
  { px: 15, fs: 0.9375, zh: "较小", en: "Compact" },
  { px: 16, fs: 1, zh: "标准", en: "Default" },
  { px: 17, fs: 1.0625, zh: "较大", en: "Large" },
  { px: 18, fs: 1.125, zh: "大", en: "Larger" },
] as const;

export const FONT_KEY = "of:font-scale";
const DEFAULT_FS = 1;

function apply(fs: number) {
  document.documentElement.style.setProperty("--fm-fs", String(fs));
  try {
    localStorage.setItem(FONT_KEY, String(fs));
  } catch {
    /* 无痕模式下 localStorage 会抛错，忽略即可 */
  }
}

export function FontScaleMenu({ compact }: { compact?: boolean }) {
  const { lang } = useI18n();
  const [fs, setFs] = useState(DEFAULT_FS);

  useEffect(() => {
    let saved = DEFAULT_FS;
    try {
      const raw = Number(localStorage.getItem(FONT_KEY));
      if (FONT_STEPS.some((s) => s.fs === raw)) saved = raw;
    } catch {
      /* ignore */
    }
    setFs(saved);
    document.documentElement.style.setProperty("--fm-fs", String(saved));
  }, []);

  const pick = (v: number) => {
    setFs(v);
    apply(v);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        title={lang === "zh" ? "字号" : "Text size"}
        className="flex items-center gap-0.5 rounded-full p-2 fs-14 font-semibold leading-none transition-colors hover:opacity-70"
        style={{ color: "var(--fm-ink-3)" }}
      >
        <span className="fs-16 leading-none">A</span>
        {!compact && <ChevronDown className="size-3 opacity-60" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[168px]">
        <DropdownMenuLabel className="fs-14 font-semibold" style={{ color: "var(--fm-ink-4)" }}>
          {lang === "zh" ? "字号" : "Text size"}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {FONT_STEPS.map((s) => (
          <DropdownMenuItem
            key={s.px}
            onSelect={() => pick(s.fs)}
            className={`gap-2 fs-14 ${s.fs === fs ? "font-semibold" : ""}`}
          >
            {/* 注意：shadcn 的 DropdownMenuItem 带 `[&_svg:not([class*='text-'])]:text-muted-foreground`，
                所以勾不能靠父元素 color 隐藏，必须在 svg 上加 text- 类。 */}
            <Check
              className={
                s.fs === fs
                  ? "size-3.5 text-[var(--color-brand)]"
                  : "size-3.5 opacity-0"
              }
            />
            <span className="flex-1">{lang === "zh" ? s.zh : s.en}</span>
            <span className="tabular-nums fs-14" style={{ color: "var(--fm-ink-4)" }}>
              {s.px}px
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
