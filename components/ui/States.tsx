import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { RetryButton } from "./RetryButton";

/**
 * 三态（加载 / 空 / 错误）统一实现，全站复用。
 * 设计取向：不画插图、不用彩色，只用一个极简符号 + 一句主文 + 一句辅文，
 * 与整站「发丝线 + 留白」的语言一致；动作按钮用墨色实心。
 *
 * · EmptyState            整块空态（页面级 / 大卡片）：符号圈 + 主文 + 辅文 + 可选动作
 * · EmptyState compact    卡片里只放一句话的空态（「暂无赛程」之类），居中 14px
 *                         需要「下一步」时由调用方传 action（如「看明天的比赛」按钮）
 * · ErrorState            加载失败 + 可选重试按钮（重试中自动忙碌态）；compact 同上
 * · SkeletonRows          列表骨架（自带 role=status + aria-busy + 读屏文案）
 * · Skeleton（components/ui/skeleton）单块骨架，shape="circle|pill" 出圆形 / 胶囊
 *
 * 所有组件都接受 className，用来补外边距或改内边距（cn 合并，后者覆盖前者）。
 */
export function EmptyState({
  icon = "—",
  title,
  hint,
  action,
  compact = false,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  /** 卡片内一句话空态：不画符号圈，主文 14px ink-3，上下 32px */
  compact?: boolean;
  className?: string;
}) {
  if (compact) {
    return (
      <div role="status" className={cn("px-card-x py-8 text-center", className)}>
        <p className="fs-14 text-[var(--fm-ink-3)]">{title}</p>
        {hint ? <p className="mx-auto mt-1 max-w-[46ch] fs-13 text-[var(--fm-ink-3)]">{hint}</p> : null}
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    );
  }
  return (
    <div
      role="status"
      className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}
    >
      <div
        aria-hidden
        className="grid size-10 place-items-center rounded-full border border-[var(--fm-line)] fs-16 text-[var(--fm-ink-4)]"
      >
        {icon}
      </div>
      <p className="mt-3 fs-16 font-semibold text-[var(--fm-ink-2)]">{title}</p>
      {hint ? <p className="mt-1 max-w-[46ch] fs-14 text-[var(--fm-ink-3)]">{hint}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/**
 * 错误态。不要把原始错误串（err.message、HTTP 状态）放进 title/hint，原始信息只进 console。
 * 有 onRetry 且没传 hint 时，辅文默认给出下一步「请检查网络后重试」；hint={null} 可关掉。
 */
export function ErrorState({
  title = "加载失败",
  hint,
  onRetry,
  retryLabel = "重试",
  retryingLabel = "正在重试…",
  retrying,
  compact = false,
  className,
}: {
  title?: ReactNode;
  hint?: ReactNode;
  /** 返回 Promise 时按钮自动进入忙碌态（disabled + aria-busy + retryingLabel） */
  onRetry?: () => void | Promise<unknown>;
  retryLabel?: string;
  retryingLabel?: string;
  /** 由调用方直接控制忙碌态（优先于 onRetry 返回的 Promise） */
  retrying?: boolean;
  /** 卡片内紧凑版：主文 14px，上下 32px */
  compact?: boolean;
  className?: string;
}) {
  const shownHint = hint === undefined && onRetry ? "请检查网络后重试" : hint;
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center px-6 text-center",
        compact ? "py-8" : "py-12",
        className,
      )}
    >
      <p className={cn("font-semibold text-[var(--fm-ink-2)]", compact ? "fs-14" : "fs-16")}>{title}</p>
      {shownHint ? <p className="mt-1 max-w-[46ch] fs-14 text-[var(--fm-ink-3)]">{shownHint}</p> : null}
      {onRetry ? (
        <RetryButton
          onRetry={onRetry}
          label={retryLabel}
          busyLabel={retryingLabel}
          retrying={retrying}
          className={compact ? "mt-3" : "mt-4"}
        />
      ) : null}
    </div>
  );
}

/** 列表骨架：行高 52px 与真实列表行一致，避免加载完成时大幅跳动 */
export function SkeletonRows({
  rows = 6,
  height = 20,
  avatar = true,
  label = "正在加载",
  className,
}: {
  rows?: number;
  /** 主条高度（px） */
  height?: number;
  /** 行首是否画 32px 圆形占位（头像 / 队徽） */
  avatar?: boolean;
  /** 读屏文案 */
  label?: string;
  className?: string;
}) {
  return (
    <div role="status" aria-busy="true" className={cn("px-4 py-2", className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          aria-hidden
          className="flex h-13 items-center gap-3"
          style={{ opacity: Math.max(0.3, 1 - i * 0.08) }}
        >
          {avatar ? <div className="fm-skeleton size-8 shrink-0" style={{ borderRadius: 9999 }} /> : null}
          <div className="min-w-0 flex-1">
            <div className="fm-skeleton" style={{ height, width: `${52 + ((i * 11) % 30)}%` }} />
          </div>
          <div className="fm-skeleton h-3 w-10 shrink-0" />
        </div>
      ))}
    </div>
  );
}
