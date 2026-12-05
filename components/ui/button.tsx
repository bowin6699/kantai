import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "@radix-ui/react-slot"

/**
 * 看台按钮（shadcn new-york 改）：
 * - 焦点：交给 app/globals.css 的全局 2px 蓝色 outline（不再叠 ring）。
 * - 禁用：opacity-50 + not-allowed 光标；悬停样式用 not-disabled: 前缀，禁用时不变色。
 * - 命中区：文字按钮 fm-hit-y（纵向补到 44），图标按钮 fm-hit（两向补到 44），视觉尺寸不变。
 *   相邻小按钮之间至少留 8px，扩展区才不会盖住邻居。
 * - 颜色全部走令牌：主按钮 --fm-on-accent、危险按钮 --fm-on-solid、链接 --fm-accent-text。
 * - 字号写在 size 里（xs = fs-12，其余 fs-14）：fs-* 是普通类、按 globals.css 的定义顺序
 *   生效，不能被 tailwind-merge 去重；调用方要放大可传 fs-16 / fs-20，要缩小请用 size="xs"。
 */
const buttonVariants = cva(
  "hv-sm inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground not-disabled:hover:bg-primary/90",
        destructive:
          "bg-destructive text-destructive-foreground not-disabled:hover:bg-destructive/90",
        outline:
          "border border-line bg-card not-disabled:hover:bg-accent not-disabled:hover:text-accent-foreground",
        secondary:
          "bg-secondary text-secondary-foreground not-disabled:hover:bg-secondary/80",
        ghost:
          "not-disabled:hover:bg-accent not-disabled:hover:text-accent-foreground",
        link: "text-brand-text underline-offset-4 not-disabled:hover:underline",
      },
      size: {
        default: "fm-hit-y h-9 px-4 py-2 fs-14 has-[>svg]:px-3",
        xs: "fm-hit-y h-6 gap-1 rounded-sm px-2 fs-12 [&_svg:not([class*='size-'])]:size-3",
        sm: "fm-hit-y h-8 gap-2 rounded-md px-3 fs-14 has-[>svg]:px-2",
        lg: "fm-hit-y h-10 rounded-md px-6 fs-14 has-[>svg]:px-4",
        icon: "fm-hit size-9 fs-14",
        "icon-xs": "fm-hit size-6 rounded-sm fs-12 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "fm-hit size-8 fs-14",
        "icon-lg": "fm-hit size-10 fs-14",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
