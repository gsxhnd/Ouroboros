"use client"

import type { ComponentProps } from "react"

import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"

import { cn } from "cn"

type Side = NonNullable<
  ComponentProps<typeof TooltipPrimitive.Positioner>["side"]
>

/**
 * 悬浮提示（Base UI Tooltip）。触发方式、焦点管理、碰撞翻转和读屏播报
 * 都由 Base UI 负责；这里只定外观和进出场过渡。
 * 业务代码一般不直接用它，而是用 common/hint 的 <Hint>。
 */

/** 共享延迟：同一片区域里连续悬停时，后面的提示不再等延迟直接出现。 */
function TooltipProvider({
  delay = 350,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delay={delay}
      {...props}
    />
  )
}

function Tooltip(props: ComponentProps<typeof TooltipPrimitive.Root>) {
  return (
    <TooltipProvider>
      <TooltipPrimitive.Root data-slot="tooltip" {...props} />
    </TooltipProvider>
  )
}

function TooltipTrigger(
  props: ComponentProps<typeof TooltipPrimitive.Trigger>
) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 8,
  children,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Popup> & {
  side?: Side
  sideOffset?: number
}) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        className="z-50 outline-none"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "relative rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background shadow-md",
            // 进出场：挂载帧与卸载帧从「略小 + 透明」过渡；触摸等即时场景不过渡。
            "origin-(--transform-origin) transition-[opacity,transform] duration-150 ease-out",
            "data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[instant]:transition-none data-[starting-style]:scale-95 data-[starting-style]:opacity-0",
            className
          )}
          {...props}
        >
          {children}
          {/* 小箭头：Floating UI 只算交叉轴的居中位置（内联 top/left），
              主轴上要自己挪出半个身位（8px 的方块转 45°，露出一半当尖角）。 */}
          <TooltipPrimitive.Arrow className="absolute size-2 rotate-45 rounded-[2px] bg-foreground data-[side=bottom]:-top-1 data-[side=left]:-right-1 data-[side=right]:-left-1 data-[side=top]:-bottom-1" />
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
