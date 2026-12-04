import type { ReactElement, ReactNode } from "react"

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

/**
 * 悬浮提示：包住一个元素（按钮、链接），鼠标悬停或键盘聚焦时在指定侧
 * 弹出一行文字。content 为空时原样透传子元素，调用方不用自己写分支，
 * 例如侧栏只在收起态才需要提示。
 */
export function Hint({
  content,
  side = "top",
  sideOffset = 8,
  children,
}: {
  content?: ReactNode
  side?: "top" | "right" | "bottom" | "left"
  sideOffset?: number
  children: ReactElement
}) {
  if (!content) {
    return children
  }
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side} sideOffset={sideOffset}>
        {content}
      </TooltipContent>
    </Tooltip>
  )
}
