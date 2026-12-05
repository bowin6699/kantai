import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * 文本输入框。
 * - 默认 44px 高（命中区；input 不能用 ::before 扩展，只能本身够高），rounded-md；
 * - 16px 字（iOS 低于 16px 聚焦时会整页放大）；调用方可传 fs-20 / fs-24 放大
 *   （fs-* 是普通类、按 globals.css 定义顺序生效，fs-12 / fs-14 压不过这里的 fs-16）；
 * - 聚焦用全局 2px 蓝色 outline（globals.css），这里不再叠 ring；
 * - 实色卡片底 + 发丝线边框，与 SearchInput 一致。
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 py-1 fs-16 text-foreground transition-colors selection:bg-primary selection:text-primary-foreground",
        "file:inline-flex file:h-7 file:border-0 file:bg-transparent file:font-medium file:text-foreground",
        "placeholder:text-ink-4 disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
