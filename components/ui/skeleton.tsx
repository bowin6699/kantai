import { cn } from "@/lib/utils"

/**
 * 单块骨架：沿用全站 .fm-skeleton（流光渐变、radius-sm、减少动态效果时停止动画）。
 * 默认圆角 radius-sm（8）。.fm-skeleton 在 @layer components 里，rounded-* 工具类可以覆盖它；
 * 也可以用 shape="circle" | "pill" 直接取全圆角（头像、胶囊）。
 * 默认 aria-hidden：读屏提示由外层容器（role="status" aria-busy）负责。
 */
function Skeleton({
  className,
  shape = "rect",
  style,
  ...props
}: React.ComponentProps<"div"> & { shape?: "rect" | "circle" | "pill" }) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("fm-skeleton", className)}
      style={shape === "rect" ? style : { borderRadius: 9999, ...style }}
      {...props}
    />
  )
}

export { Skeleton }
