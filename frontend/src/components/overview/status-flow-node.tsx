import {
  CloudIcon,
  DatabaseIcon,
  FolderSyncIcon,
  HardDriveIcon,
} from "lucide-react"
import { m, useReducedMotion } from "motion/react"

import { StatusChip } from "@/components/common/status-chip"
import { MOTION_DURATION, MOTION_EASE } from "@/components/motion/reveal"

/** 链路画布里的一个端点：图标 + 标题 + 详情 + 状态。 */
export type StatusNode = {
  id: string
  icon: "sync" | "mount" | "storage" | "cloud"
  title: string
  detail: string
  status: string
}

/**
 * 链路画布里的端点块：图标 + 标题 + 详情，title 挂完整路径，
 * 状态由 StatusChip 表达。left/right 决定进场方向，让两侧节点像
 * 从任务端和挂载端流进枢纽；悬停时轻微抬起。
 */
export function StatusButton({
  node,
  side = "left",
  index = 0,
}: {
  node: StatusNode
  side?: "left" | "right"
  index?: number
}) {
  const reduced = useReducedMotion()
  return (
    <m.div
      className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 px-2.5 py-2 ring-1 ring-foreground/10 transition-colors duration-200 hover:bg-muted hover:ring-primary/30"
      title={node.detail}
      initial={reduced ? false : { opacity: 0, x: side === "right" ? 14 : -14 }}
      animate={{ opacity: 1, x: 0 }}
      whileHover={reduced ? undefined : { y: -2 }}
      transition={{
        duration: MOTION_DURATION.slow,
        ease: MOTION_EASE,
        delay: reduced ? 0 : 0.3 + index * 0.07,
      }}
    >
      <IconFor icon={node.icon} />
      <span className="min-w-0 flex-1 truncate text-xs">
        <span className="block truncate leading-tight font-medium">
          {node.title}
        </span>
        <span className="block truncate text-muted-foreground">
          {node.detail}
        </span>
      </span>
      {/* 列太窄时状态芯片会把标题挤没；窄列里的状态由下方「运行中的任务」列表给出。 */}
      <span className="@max-[11.25rem]:hidden">
        <StatusChip status={node.status} />
      </span>
    </m.div>
  )
}

function IconFor({ icon }: { icon: StatusNode["icon"] }) {
  const size = "size-4 shrink-0 text-muted-foreground"
  switch (icon) {
    case "sync":
      return <FolderSyncIcon className={size} aria-hidden />
    case "mount":
      return <HardDriveIcon className={size} aria-hidden />
    case "storage":
      return <DatabaseIcon className={size} aria-hidden />
    default:
      return <CloudIcon className={size} aria-hidden />
  }
}
