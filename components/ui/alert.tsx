import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const alertVariants = cva(
  // 图标与首行文字垂直居中：位移 = (行高 − 图标高) / 2，随字号缩放自动跟随
  "relative grid w-full grid-cols-[0_1fr] items-start gap-y-1 rounded-lg border border-line px-4 py-3 fs-14 has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] has-[>svg]:gap-x-3 [&>svg]:size-4 [&>svg]:translate-y-[calc((1lh_-_100%)/2)] [&>svg]:text-current",
  {
    variants: {
      variant: {
        default: "bg-card text-card-foreground",
        // 红色文字用 --fm-red-text（白卡 ≥4.5:1），不叠透明度
        destructive:
          "bg-card text-[var(--fm-red-text)] *:data-[slot=alert-description]:text-[var(--fm-red-text)] [&>svg]:text-current",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        "col-start-2 line-clamp-1 min-h-4 font-medium tracking-tight",
        className
      )}
      {...props}
    />
  )
}

function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        "col-start-2 grid justify-items-start gap-1 fs-14 text-ink-3",
        className
      )}
      {...props}
    />
  )
}

export { Alert, AlertTitle, AlertDescription }
