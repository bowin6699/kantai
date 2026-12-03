"use client";

import { forwardRef } from "react";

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
  /** 外层尺寸：sm = 顶栏 196px，md = 页面内搜索框（默认） */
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
    className="shrink-0 opacity-60"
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
        className={`flex w-full items-center gap-2 rounded-[7px] border transition-colors ${className ?? ""}`}
        style={{
          borderColor: "var(--fm-line)",
          background: "var(--fm-card)",
          padding: sm ? "6px 9px" : "8px 11px",
        }}
        /* 聚焦环交给 app/globals.css 的 [data-search-shell]:focus-within 统一绘制：
           React 重渲染会用 style prop 覆盖掉事件里手写的 inline 样式，所以不能写在 JS 里。 */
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
          className={`min-w-0 flex-1 bg-transparent outline-none placeholder:opacity-55 ${sm ? "fs-14" : "fs-14"} ${inputClassName ?? ""}`}
          style={{ color: "var(--fm-ink)" }}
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
            className="grid shrink-0 place-items-center rounded-full transition-opacity hover:opacity-100"
            style={{
              width: 18,
              height: 18,
              background: "var(--fm-hover)",
              color: "var(--fm-ink-3)",
              opacity: 0.9,
            }}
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
