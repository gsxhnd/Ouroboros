import { useTranslation } from "react-i18next"
import {
  ArrowDownIcon,
  ArrowRightIcon,
  ClockIcon,
  FlaskConicalIcon,
  HistoryIcon,
  PencilIcon,
  PlayIcon,
  RefreshCcwIcon,
  SquareIcon,
  TrashIcon,
} from "lucide-react"

import { StatusChip } from "@/components/common/status-chip"
import { SwitchField } from "@/components/common/switch-field"
import { JobProgress } from "@/components/common/job-rows"
import { Collapse } from "@/components/motion/reveal"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { endpointLabel, operationLabel, scheduleLabel } from "@/lib/sync/labels"
import type { JobSnapshot, SyncRun, SyncTask, SyncFilters } from "@/lib/types"
import { formatBytes, formatTime, runDuration } from "@/lib/format"
import { TERMINAL_JOB_STATUSES } from "@/stores/sync-store"
import { cn } from "cn"

/** 过滤器组是否完全为空（不含任何规则）。 */
function isFiltersEmpty(filters: SyncFilters): boolean {
  return (
    (filters.include?.length ?? 0) === 0 &&
    (filters.exclude?.length ?? 0) === 0 &&
    !filters.min_size &&
    !filters.max_size
  )
}

/** 单个端点块：标签用小字，值用等宽字体并保留 title 看全路径。 */
function EndpointBlock({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone: "source" | "target"
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1.5">
      <p
        className={cn(
          "text-[10px] leading-none",
          tone === "source" ? "text-primary" : "text-success-foreground"
        )}
      >
        {label}
      </p>
      <p
        className="mt-1 truncate font-mono text-[11px] leading-none"
        title={value}
      >
        {value}
      </p>
    </div>
  )
}

/**
 * 单个同步任务卡片：名称与徽标、源 / 目标双块、计划与最近结果、运行操作。
 * 点击卡片进入该任务的执行记录页；开关与按钮区阻断冒泡保持原交互。
 */
export function TaskCard({
  task,
  jobs,
  latest,
  onOpen,
  onRun,
  onDryRun,
  onEdit,
  onDelete,
  onToggleEnabled,
  onResync,
  onStop,
  rcloneReady,
}: {
  task: SyncTask
  jobs: JobSnapshot[]
  latest?: SyncRun | null
  rcloneReady: boolean
  onOpen: () => void
  onRun: () => void
  onDryRun: () => void
  onEdit: () => void
  onDelete: () => void
  onToggleEnabled: (enabled: boolean) => void
  onResync: () => void
  onStop: () => void
}) {
  const { t } = useTranslation()
  const job = jobs.find(
    (item) =>
      item.edge_id === task.id && !TERMINAL_JOB_STATUSES.has(item.status)
  )
  const running = job !== undefined
  const lastResult = task.last_result

  return (
    <Card className="surface-interactive relative gap-0!">
      {/*
        整卡可点。直接给 Card 挂 onClick 的话，卡片有 cursor-pointer 和悬停
        抬起，键盘用户却既看不到焦点也按不到。铺一层按钮接管点击与键盘焦点，
        需要自己处理交互的区域（开关、端点提示、底部操作区）用 relative 抬到
        它上面——role="button" 会把卡片里的按钮嵌套进按钮，不合法。
      */}
      <button
        type="button"
        className="absolute inset-0 z-0 rounded-[inherit] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        onClick={onOpen}
        aria-label={t("sync.viewRuns")}
        title={t("sync.viewRuns")}
      />
      <CardContent className="flex flex-col gap-3 pb-4">
        <div className="relative z-10 flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium">{task.name}</span>
              <Badge variant="outline" className="shrink-0 font-normal">
                {operationLabel(task, t)}
              </Badge>
              {!task.enabled ? (
                <Badge variant="secondary" className="shrink-0 font-normal">
                  {t("sync.disabled")}
                </Badge>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {task.bw_limit ? (
                <Badge variant="secondary" className="font-normal">
                  {t("sync.bwLimit")} {task.bw_limit}
                </Badge>
              ) : null}
              {task.max_transfer ? (
                <Badge variant="secondary" className="font-normal">
                  {t("sync.maxTransfer")} {task.max_transfer}
                </Badge>
              ) : null}
              {task.filters && !isFiltersEmpty(task.filters) ? (
                <Badge variant="secondary" className="font-normal">
                  {t("sync.filtersBadge", {
                    count:
                      (task.filters.include?.length ?? 0) +
                      (task.filters.exclude?.length ?? 0) +
                      (task.filters.min_size || task.filters.max_size ? 1 : 0),
                  })}
                </Badge>
              ) : null}
              {task.checksum ? (
                <Badge variant="secondary" className="font-normal">
                  {t("sync.checksumBadge")}
                </Badge>
              ) : null}
            </div>
          </div>
          <SwitchField
            label={t("sync.enabled")}
            checked={task.enabled}
            disabled={running}
            onCheckedChange={onToggleEnabled}
          />
        </div>

        <div
          className="relative z-10 grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center"
          title={task.impact}
          onClick={onOpen}
        >
          <EndpointBlock
            label={t("sync.source")}
            value={endpointLabel(task.source)}
            tone="source"
          />
          <span className="hidden size-7 place-items-center rounded-full bg-muted text-muted-foreground sm:grid">
            <ArrowRightIcon className="size-3.5" aria-hidden />
          </span>
          <ArrowDownIcon
            className="mx-auto size-3.5 text-muted-foreground sm:hidden"
            aria-hidden
          />
          <EndpointBlock
            label={t("sync.target")}
            value={endpointLabel(task.target)}
            tone="target"
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <ClockIcon className="size-3.5" aria-hidden />
            {scheduleLabel(task, t)}
          </span>
          <span>
            {t("sync.nextRun")}
            {formatTime(task.next_run)}
          </span>
          <span className="flex min-w-0 items-center gap-1">
            {t("sync.lastResult")}
            <StatusChip status={lastResult?.status ?? null} />
            {latest ? (
              <span className="whitespace-nowrap">
                · {runDuration(latest.started_at, latest.finished_at)}
                {latest.stats ? ` · ${formatBytes(latest.stats.bytes)}` : ""}
              </span>
            ) : null}
            {lastResult?.status === "failed" || lastResult?.error ? (
              <span className="max-w-56 truncate" title={lastResult.error}>
                {lastResult.error}
              </span>
            ) : null}
          </span>
        </div>

        <Collapse open={running}>
          {job ? <JobProgress job={job} /> : null}
        </Collapse>
      </CardContent>
      <CardFooter className="relative z-10 flex-wrap gap-2 border-t border-border/60">
        <Button
          size="xs"
          disabled={running || !task.enabled || !rcloneReady}
          onClick={onRun}
        >
          <PlayIcon data-icon="inline-start" />
          {t("sync.runNow")}
        </Button>
        {running ? (
          <Button size="xs" variant="outline" onClick={onStop}>
            <SquareIcon data-icon="inline-start" />
            {t("sync.stop")}
          </Button>
        ) : (
          <Button
            size="xs"
            variant="outline"
            disabled={!task.enabled || !rcloneReady}
            onClick={onDryRun}
            title={t("sync.dryRun")}
          >
            <FlaskConicalIcon data-icon="inline-start" />
            {t("sync.dryRun")}
          </Button>
        )}
        {task.operation === "bisync" && !running ? (
          <Button
            size="xs"
            variant="outline"
            disabled={!rcloneReady}
            onClick={onResync}
          >
            <RefreshCcwIcon data-icon="inline-start" />
            {t("sync.resyncAction")}
          </Button>
        ) : null}
        <span className="ms-auto flex items-center gap-1">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t("sync.viewRuns")}
            title={t("sync.viewRuns")}
            onClick={onOpen}
          >
            <HistoryIcon />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t("common.edit")}
            title={t("common.edit")}
            onClick={onEdit}
          >
            <PencilIcon />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t("common.delete")}
            title={t("common.delete")}
            onClick={onDelete}
          >
            <TrashIcon />
          </Button>
        </span>
      </CardFooter>
    </Card>
  )
}
