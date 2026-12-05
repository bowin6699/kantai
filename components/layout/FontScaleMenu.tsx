"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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

  const zh = lang === "zh";
  const current = FONT_STEPS.find((s) => s.fs === fs);

  return (
    <DropdownMenu>
      {/* 视觉 36px 高（与顶栏图标按钮一致），fm-hit 扩到 44×44 */}
      <DropdownMenuTrigger
        title={zh ? "字号" : "Text size"}
        aria-label={
          zh
            ? `调整字号（当前：${current ? current.zh : "标准"}）`
            : `Adjust text size (current: ${current ? current.en : "Default"})`
        }
        className="fm-hit inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-md px-2 fs-14 font-semibold text-ink-3 transition-colors hover:bg-hover data-[state=open]:bg-hover"
      >
        <span aria-hidden className="fs-16">A</span>
        {!compact && <ChevronDown aria-hidden className="size-3 opacity-60" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-42">
        <DropdownMenuLabel className="font-semibold text-ink-4">
          {zh ? "字号" : "Text size"}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* 单选：radio item 自带 aria-checked 与左侧勾号 */}
        <DropdownMenuRadioGroup value={String(fs)} onValueChange={(v) => pick(Number(v))}>
          {FONT_STEPS.map((s) => (
            <DropdownMenuRadioItem
              key={s.px}
              value={String(s.fs)}
              className={s.fs === fs ? "font-semibold" : undefined}
            >
              <span className="flex-1">{zh ? s.zh : s.en}</span>
              <span className="tabular-nums text-ink-3">{s.px}px</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
