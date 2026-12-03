import type { ReactNode } from "react";

/**
 * 空态 / 错误态 / 加载骨架的统一实现。
 * 设计取向：不画插图、不用彩色，只用一个极简符号 + 一句主文 + 一句辅文，
 * 与整站「发丝线 + 留白」的语言一致；动作按钮用墨色实心（--fm-solid）。
 */
export function EmptyState({
  icon = "—",
  title,
  hint,
  action,
}: {
  icon?: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div
        aria-hidden
        className="grid h-10 w-10 place-items-center rounded-full border fs-16"
        style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-4)" }}
      >
        {icon}
      </div>
      <p className="mt-3 fs-16 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        {title}
      </p>
      {hint ? (
        <p className="mt-1 max-w-[46ch] fs-14" style={{ color: "var(--fm-ink-4)" }}>
          {hint}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "加载失败",
  hint,
  onRetry,
  retryLabel = "重试",
}: {
  title?: string;
  hint?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <p className="fs-16 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        {title}
      </p>
      {hint ? (
        <p className="mt-1 max-w-[46ch] fs-14" style={{ color: "var(--fm-ink-4)" }}>
          {hint}
        </p>
      ) : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="fm-press mt-4 rounded-[var(--r-2)] px-4 py-1.5 fs-14 font-semibold"
          style={{ background: "var(--fm-ink)", color: "var(--fm-on-ink)" }}
        >
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}

/** 列表骨架：行高与真实行一致，避免加载完成时大幅跳动 */
export function SkeletonRows({ rows = 6, height = 20 }: { rows?: number; height?: number }) {
  return (
    <div className="px-4 py-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 py-2.5" style={{ opacity: 1 - i * 0.08 }}>
          <div className="fm-skeleton h-8 w-8 shrink-0 rounded-full" />
          <div className="flex-1">
            <div className="fm-skeleton rounded-[4px]" style={{ height, width: `${52 + ((i * 11) % 30)}%` }} />
          </div>
          <div className="fm-skeleton h-3 w-10 rounded-[4px]" />
        </div>
      ))}
    </div>
  );
}
