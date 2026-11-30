import { ArrowRightIcon } from "lucide-react"

import { cn } from "cn"

/**
 * 源 → 目标的同一行展示。panel 用在任务 / 挂载卡片上，
 * compact 用在运行中任务的紧凑行里。
 */
export function EndpointPair({
  source,
  target,
  title,
  compact = false,
}: {
  source: string
  target: string
  title?: string
  compact?: boolean
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center",
        compact
          ? "gap-1 text-xs text-muted-foreground"
          : "gap-2 rounded-lg bg-muted/60 px-3 py-2"
      )}
      title={title}
    >
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          compact ? undefined : "font-mono text-xs"
        )}
      >
        {source}
      </span>
      <ArrowRightIcon
        className={cn(
          "shrink-0 text-muted-foreground",
          compact ? "size-3" : "size-3.5"
        )}
        aria-hidden
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          compact ? undefined : "font-mono text-xs"
        )}
      >
        {target}
      </span>
    </div>
  )
}

/** 确认对话框里的源 / 目标对照，危险操作在执行前必须看清两端。 */
export function EndpointSummary({
  sourceLabel,
  source,
  targetLabel,
  target,
}: {
  sourceLabel: string
  source: string
  targetLabel: string
  target: string
}) {
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 rounded-lg bg-muted px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{sourceLabel}</dt>
      <dd className="truncate font-mono text-xs">{source}</dd>
      <dt className="text-xs text-muted-foreground">{targetLabel}</dt>
      <dd className="truncate font-mono text-xs">{target}</dd>
    </dl>
  )
}
