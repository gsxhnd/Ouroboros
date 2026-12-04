import {
  CloudIcon,
  DatabaseIcon,
  FolderSyncIcon,
  HardDriveIcon,
} from "lucide-react"

import { StatusChip } from "@/components/common/status-chip"
import { Skeleton } from "@/components/ui/skeleton"
import { Card, CardContent } from "@/components/ui/card"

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
 * 状态由 StatusChip 表达。
 */
export function StatusButton({ node }: { node: StatusNode }) {
  return (
    <div
      className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 px-2.5 py-2 ring-1 ring-foreground/10"
      title={node.detail}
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
      <StatusChip status={node.status} />
    </div>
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

/** 链路画布加载占位：与真实卡片同构（三列布局 + 中央节点）。 */
export function StatusFlowSkeleton({ label }: { label: string }) {
  return (
    <Card role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <CardContent className="flex flex-col gap-4 pt-4" aria-hidden>
        <div className="grid grid-cols-[minmax(5.5rem,1fr)_4rem_minmax(5.5rem,1fr)] items-center gap-x-1">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-12 w-full" />
          </div>
          <div className="flex justify-center">
            <Skeleton className="size-11 rounded-full" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-12 w-full" />
          </div>
        </div>
        <Skeleton className="h-3 w-40 self-center" />
      </CardContent>
    </Card>
  )
}
