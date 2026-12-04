import { cn } from "cn"

/**
 * 骨架占位原语：一块脉冲的灰面，尺寸完全由调用方的 className 决定。
 * 页面级列表加载用它拼出和真实内容同构的占位，数据到达前布局不跳。
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn(
        "animate-pulse rounded-md bg-foreground/[0.06] dark:bg-foreground/[0.09]",
        className
      )}
      {...props}
    />
  )
}

export { Skeleton }
