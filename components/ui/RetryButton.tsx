"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * ErrorState 的重试按钮（单独成文件：States.tsx 保持可在服务端组件里直接用）。
 * - onRetry 返回 Promise 时自动进入忙碌态，结束（成功或失败）后恢复；
 * - 也可以由调用方传 `retrying` 直接控制。
 * 忙碌时 disabled + aria-busy，文字换成 busyLabel。
 */
export function RetryButton({
  onRetry,
  label,
  busyLabel,
  retrying,
  className,
}: {
  onRetry: () => void | Promise<unknown>;
  label: string;
  busyLabel: string;
  retrying?: boolean;
  className?: string;
}) {
  const [pending, setPending] = useState(false);
  const busy = retrying ?? pending;

  return (
    <button
      type="button"
      disabled={busy}
      aria-busy={busy || undefined}
      onClick={() => {
        const result = onRetry();
        if (result && typeof (result as Promise<unknown>).then === "function") {
          setPending(true);
          const done = () => setPending(false);
          (result as Promise<unknown>).then(done, done);
        }
      }}
      className={cn(
        "fm-press fm-hit-y inline-flex items-center justify-center gap-2 rounded-md bg-[var(--fm-ink)] px-4 py-2 fs-14 font-semibold text-[var(--fm-on-ink)] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
    >
      {busy ? <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" /> : null}
      {busy ? busyLabel : label}
    </button>
  );
}
