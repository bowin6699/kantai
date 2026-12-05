"use client";

import { forwardRef } from "react";
import { cn } from "@/lib/utils";

/**
 * 全站统一搜索输入框外壳。
 *
 * 之前各页各写一份：内层 `<input>` 会露出浏览器默认的黑色直角 outline，
 * 和外层圆角边框叠成双框；也没有一键清空按钮。这里把外壳、聚焦环、
 * 清空按钮、图标一次做齐，页面只传 value/onChange。
 *
 * 聚焦环用 `:focus-within` 画在外层容器上（圆角），内层 input 一律
 * `outline-none`，因此不会出现双框。
 */
export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  /**
   * 外层尺寸：sm = 顶栏（外壳 36px 高），md = 页面内搜索框（默认，外壳 44px 高）。
   * 两档的 input 本身都是 44px 高（透明，上下溢出外壳），触屏命中区始终 ≥44。
   */
  size?: "sm" | "md";
  className?: string;
  inputClassName?: string;
  /** 右侧额外节点（例如类型筛选），渲染在清空按钮左侧 */
  rightSlot?: React.ReactNode;
  ariaLabel?: string;
  autoFocus?: boolean;
}

const MAGNIFIER = (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden
    className="shrink-0"
  >
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.2-3.2" />
  </svg>
);

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput(
    {
      value,
      onChange,
      onFocus,
      onBlur,
      onKeyDown,
      placeholder,
      size = "md",
      className,
      inputClassName,
      rightSlot,
      ariaLabel,
      autoFocus,
    },
    ref,
  ) {
    const sm = size === "sm";
    return (
      <div
        data-search-shell=""
        /* 聚焦环交给 app/globals.css 的 [data-search-shell]:focus-within 统一绘制：
           React 重渲染会用 style prop 覆盖掉事件里手写的 inline 样式，所以不能写在 JS 里。
           放大镜走 currentColor = ink-4（白卡底 4.8:1，暗色卡底同样达标）。 */
        /* cn 合并：调用方传的 w-* 等会覆盖这里的 w-full（字符串拼接时两者同时存在，
           谁生效取决于 CSS 输出顺序，顶栏 w-52 曾被 w-full 压掉） */
        className={cn(
          "flex w-full items-center gap-2 rounded-md border border-line bg-card px-3 text-ink-4 transition-colors",
          sm ? "h-9" : "h-11",
          className,
        )}
      >
        {MAGNIFIER}
        <input
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label={ariaLabel ?? placeholder}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          className={`h-11 min-w-0 flex-1 bg-transparent fs-14 text-ink outline-none placeholder:text-ink-4 placeholder:opacity-100 ${inputClassName ?? ""}`}
        />
        {rightSlot}
        {value ? (
          <button
            type="button"
            data-search-clear=""
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange("");
            }}
            aria-label="清空搜索"
            /* 视觉 20×20，fm-hit 扩到 44×44（右侧正好到外壳边框，不越出卡片） */
            className="fm-hit grid size-5 shrink-0 place-items-center rounded-full bg-hover text-ink-3 opacity-90 transition-opacity hover:opacity-100"
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        ) : null}
      </div>
    );
  },
);
