import { useTranslation } from "react-i18next"
import {
  ClockIcon,
  FlaskConicalIcon,
  HistoryIcon,
  PencilIcon,
  PlayIcon,
  RefreshCcwIcon,
  SquareIcon,
  TrashIcon,
} from "lucide-react"

import { EndpointPair } from "@/components/common/endpoint-pair"
import { StatusChip } from "@/components/common/status-chip"
import { SwitchField } from "@/components/common/switch-field"
import { Collapse } from "@/components/motion/reveal"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { JobProgress } from "@/components/common/job-rows"
import { endpointLabel, operationLabel, scheduleLabel } from "@/lib/sync/labels"
import type { JobSnapshot, SyncRun, SyncTask, SyncFilters } from "@/lib/types"
import { formatBytes, formatTime, runDuration } from "@/lib/format"
import { TERMINAL_JOB_STATUSES } from "@/stores/sync-store"

/** 过滤器组是否完全为空（不含任何规则）。 */
function isFiltersEmpty(filters: SyncFilters): boolean {
  return (
    (filters.include?.length ?? 0) === 0 &&
    (filters.exclude?.length ?? 0) === 0 &&
    !filters.min_size &&
    !filters.max_size
  )
}

/**
 * 单个同步任务卡片（任务页概览）：徽标、端点、计划、最近一次执行与操作。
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
}: {
  task: SyncTask
  jobs: JobSnapshot[]
  latest?: SyncRun | null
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
    <Card
      className="surface-interactive gap-0!"
      onClick={onOpen}
      title={t("sync.viewRuns")}
    >
      <CardContent className="flex flex-col gap-3 pb-4">
        <div
          className="flex items-start justify-between gap-3"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium">{task.name}</span>
            <Badge variant="outline" className="font-normal">
              {operationLabel(task, t)}
            </Badge>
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
                    (task.filters.exclude?.length ?? 0),
                })}
              </Badge>
            ) : null}
            {task.checksum ? (
              <Badge variant="secondary" className="font-normal">
                {t("sync.checksumBadge")}
              </Badge>
            ) : null}
          </div>
          <SwitchField
            label={t("sync.enabled")}
            checked={task.enabled}
            disabled={running}
            onCheckedChange={onToggleEnabled}
          />
        </div>

        <EndpointPair
          source={endpointLabel(task.source)}
          target={endpointLabel(task.target)}
          title={task.impact}
        />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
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
      <CardFooter
        className="flex-wrap gap-2"
        onClick={(event) => event.stopPropagation()}
      >
        <Button size="xs" disabled={running || !task.enabled} onClick={onRun}>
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
            disabled={!task.enabled}
            onClick={onDryRun}
            title={t("sync.dryRun")}
          >
            <FlaskConicalIcon data-icon="inline-start" />
            {t("sync.dryRun")}
          </Button>
        )}
        {task.operation === "bisync" && !running ? (
          <Button size="xs" variant="outline" onClick={onResync}>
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
