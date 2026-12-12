import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate, useParams } from "react-router"
import {
  ArrowLeftIcon,
  FlaskConicalIcon,
  PencilIcon,
  PlayIcon,
  RefreshCcwIcon,
  SquareIcon,
  TrashIcon,
} from "lucide-react"
import { toast } from "sonner"

import {
  ResyncConfirmDialog,
  RunConfirmDialog,
} from "@/components/sync/confirm-dialogs"
import {
  EndpointPair,
  EndpointSummary,
} from "@/components/common/endpoint-pair"
import { EmptyHint, ErrorNote, WarningNote } from "@/components/common/notes"
import { RunListSkeleton } from "@/components/common/skeletons"
import {
  PageContainer,
  PageHeader,
  SectionHeading,
} from "@/components/common/page-header"
import { StatusChip } from "@/components/common/status-chip"
import { SwitchField } from "@/components/common/switch-field"
import { ConfirmNameDialog } from "@/components/common/confirm-name-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { ActiveJobRow } from "@/components/common/job-rows"
import { RunRow } from "@/components/sync/run-list"
import { TaskDialog } from "@/components/sync/task-dialog"
import {
  bisyncNeedsResync,
  endpointLabel,
  operationLabel,
  scheduleLabel,
} from "@/lib/sync/labels"
import {
  TERMINAL_JOB_STATUSES,
  subscribeSyncJobs,
  useSyncStore,
} from "@/stores/sync-store"
import { callQuiet } from "@/lib/http/client"
import type { RemoteInfo, SyncRun } from "@/lib/types"
import { formatBytes, formatTime, runDuration } from "@/lib/format"
import { useRcloneStore } from "@/stores/rclone-store"

const RUNS_PAGE_SIZE = 50

/**
 * 单个同步任务的执行记录页（/tasks/:taskId）。
 * 顶部是任务概览与正在进行的运行，下面是该任务在 bbolt 里的每次执行记录。
 */
function ConfigItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] leading-none text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-mono text-xs" title={value}>
        {value}
      </p>
    </div>
  )
}

export function TaskDetailPage() {
  const { taskId } = useParams()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const task = useSyncStore((state) =>
    taskId ? (state.tasks.find((item) => item.id === taskId) ?? null) : null
  )
  const tasksLoaded = useSyncStore((state) => state.loaded)
  const jobs = useSyncStore((state) => state.jobs)
  const load = useSyncStore((state) => state.load)
  const runTask = useSyncStore((state) => state.runTask)
  const stopJob = useSyncStore((state) => state.stopJob)
  const patchTask = useSyncStore((state) => state.patchTask)
  const deleteTask = useSyncStore((state) => state.deleteTask)
  const rcloneRunning = useRcloneStore(
    (state) => state.status?.running ?? false
  )
  const [runConfirmOpen, setRunConfirmOpen] = useState(false)
  const [resyncConfirmOpen, setResyncConfirmOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [remotes, setRemotes] = useState<RemoteInfo[]>([])

  const [runs, setRuns] = useState<SyncRun[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  // “加载更多”按当前长度计算偏移；ref 让 fetchRuns 保持稳定引用。
  const runsRef = useRef<SyncRun[]>([])
  const fetching = useRef(false)

  useEffect(() => {
    void callQuiet<{ remotes: RemoteInfo[] }>("/api/remotes")
      .then((data) => setRemotes(data.remotes))
      .catch(() => setRemotes([]))
  }, [])

  const fetchRuns = useCallback(
    async (append: boolean) => {
      if (!taskId || fetching.current) {
        return
      }
      fetching.current = true
      if (append) {
        setLoadingMore(true)
      } else {
        runsRef.current = []
        setRuns([])
        setTotal(0)
        setExpanded(null)
        setLoading(true)
        setFetchError(null)
      }
      const offset = append ? runsRef.current.length : 0
      try {
        const data = await callQuiet<{
          runs: SyncRun[]
          total: number
        }>(
          `/api/sync/tasks/${encodeURIComponent(taskId)}/runs?limit=${RUNS_PAGE_SIZE}&offset=${offset}`
        )
        const fetched = data.runs ?? []
        runsRef.current = append ? [...runsRef.current, ...fetched] : fetched
        setRuns(runsRef.current)
        setTotal(data.total ?? 0)
        setFetchError(null)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (append) {
          toast.error(message)
        } else {
          setFetchError(message)
        }
      } finally {
        fetching.current = false
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [taskId]
  )

  // fetchRuns 通过 ref 供各 effect 调用，避免依赖数组与 lint 规则打架。
  const fetchRunsRef = useRef(fetchRuns)
  useEffect(() => {
    fetchRunsRef.current = fetchRuns
  }, [fetchRuns])

  useEffect(() => {
    void load()
    void fetchRunsRef.current(false)
    return subscribeSyncJobs()
    // taskId 语义上是本 effect 的依赖（切换任务时重新拉取），只是被 ref 内部闭包隐藏了。
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [load, taskId])

  // 正在进行的运行落定（从列表里消失）后，重新拉取第一页拿到终态记录。
  const activeJob = jobs.find(
    (item) => item.edge_id === taskId && !TERMINAL_JOB_STATUSES.has(item.status)
  )
  const hadActive = useRef(false)
  useEffect(() => {
    if (hadActive.current && !activeJob) {
      void fetchRunsRef.current(false)
    }
    hadActive.current = Boolean(activeJob)
  }, [activeJob])

  const lastResult = task?.last_result ?? null
  // last_result 是任务上的权威快照；历史库为空时仍要显示上次成败。
  const lastRun = lastResult
    ? (runs.find((run) => run.id === lastResult.job_id) ?? null)
    : null
  const taskFound = !tasksLoaded || task !== null
  const running = Boolean(activeJob)
  const filterTotal = task
    ? (task.filters?.include?.length ?? 0) +
      (task.filters?.exclude?.length ?? 0) +
      (task.filters?.min_size || task.filters?.max_size ? 1 : 0)
    : 0
  const strategyLabels = [
    task?.tuning?.size_only ? t("sync.sizeOnly") : null,
    task?.tuning?.no_traverse ? t("sync.noTraverse") : null,
    task?.tuning?.ignore_existing ? t("sync.ignoreExisting") : null,
    task?.tuning?.immutable ? t("sync.immutable") : null,
  ].filter((label): label is string => label !== null)

  const requestRun = () => {
    if (!task) {
      return
    }
    // 与任务列表一致：危险操作先确认源、目标和影响，确认后再执行。
    if (task.destructive) {
      setRunConfirmOpen(true)
      return
    }
    runTask(task.id).then(
      () => toast.success(t("sync.runStarted", { name: task.name })),
      () => undefined
    )
  }

  const confirmRun = () => {
    if (!task) {
      return
    }
    setRunConfirmOpen(false)
    const resync = bisyncNeedsResync(task)
    runTask(task.id, { resync }).then(
      () =>
        toast.success(
          t(resync ? "sync.resyncStarted" : "sync.runStarted", {
            name: task.name,
          })
        ),
      () => undefined
    )
  }

  const requestDryRun = () => {
    if (!task) {
      return
    }
    runTask(task.id, { dryRun: true }).then(
      () => toast.success(t("sync.dryRunStarted", { name: task.name })),
      () => undefined
    )
  }

  const requestResync = () => {
    if (!task) {
      return
    }
    // resync 会双向传播删除，无论上次结果如何都先确认。
    setResyncConfirmOpen(true)
  }

  const confirmDelete = async () => {
    if (!task) {
      return
    }
    setDeleteOpen(false)
    try {
      await deleteTask(task.id)
    } catch {
      return
    }
    toast.success(t("sync.deleteDone", { name: task.name }))
    navigate("/tasks")
  }

  const toggleEnabled = (enabled: boolean) => {
    if (task) {
      void patchTask(task.id, { enabled })
    }
  }

  return (
    <PageContainer>
      <PageHeader
        leading={
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2.5 text-muted-foreground"
            onClick={() => navigate("/tasks")}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            {t("sync.backToList")}
          </Button>
        }
        title={task?.name ?? t("sync.runsTitle")}
        description={t("sync.runsDescription")}
        actions={
          task ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDialogOpen(true)}
              >
                <PencilIcon data-icon="inline-start" />
                {t("common.edit")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeleteOpen(true)}
              >
                <TrashIcon data-icon="inline-start" />
                {t("common.delete")}
              </Button>
            </>
          ) : null
        }
      />

      {!rcloneRunning ? (
        <WarningNote>{t("sync.rcloneOffline")}</WarningNote>
      ) : null}

      {!taskFound ? (
        <EmptyHint>{t("sync.taskNotFound")}</EmptyHint>
      ) : (
        <>
          {task ? (
            <Card className="gap-0">
              <CardContent className="flex flex-col gap-3 py-3.5">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge variant="outline" className="font-normal">
                    {operationLabel(task, t)}
                  </Badge>
                  <Badge variant="secondary" className="font-normal">
                    {scheduleLabel(task, t)}
                  </Badge>
                  {!task.enabled ? (
                    <Badge variant="secondary" className="font-normal">
                      {t("sync.disabled")}
                    </Badge>
                  ) : null}
                  {lastResult ? (
                    <StatusChip status={lastResult.status} />
                  ) : null}
                  <div className="ms-auto">
                    <SwitchField
                      label={t("sync.enabled")}
                      checked={task.enabled}
                      disabled={running}
                      onCheckedChange={toggleEnabled}
                    />
                  </div>
                </div>
                <EndpointPair
                  source={endpointLabel(task.source)}
                  target={endpointLabel(task.target)}
                />

                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-4">
                  <ConfigItem
                    label={t("sync.bwLimit")}
                    value={task.bw_limit || t("sync.noLimit")}
                  />
                  <ConfigItem
                    label={t("sync.maxTransfer")}
                    value={task.max_transfer || t("sync.noLimit")}
                  />
                  <ConfigItem
                    label={t("sync.parallel")}
                    value={`${task.tuning?.transfers ?? 4} / ${task.tuning?.checkers ?? 8}`}
                  />
                  <ConfigItem
                    label={t("sync.filters")}
                    value={
                      filterTotal > 0
                        ? t("sync.filtersActive", { count: filterTotal })
                        : "—"
                    }
                  />
                  <ConfigItem
                    label={t("sync.compareMode")}
                    value={
                      task.checksum
                        ? t("sync.compareChecksum")
                        : t("sync.compareSizeTime")
                    }
                  />
                  <ConfigItem
                    label={t("sync.maxDelete")}
                    value={
                      task.tuning?.max_delete !== undefined
                        ? String(task.tuning.max_delete)
                        : t("sync.noLimit")
                    }
                  />
                  <ConfigItem
                    label={t("sync.nextRun")}
                    value={formatTime(task.next_run)}
                  />
                  <ConfigItem
                    label={t("sync.lastRun")}
                    value={
                      lastRun
                        ? `${runDuration(lastRun.started_at, lastRun.finished_at)}${lastRun.stats ? ` · ${formatBytes(lastRun.stats.bytes)}` : ""}`
                        : "—"
                    }
                  />
                </div>

                {strategyLabels.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {strategyLabels.map((label) => (
                      <Badge
                        key={label}
                        variant="secondary"
                        className="font-normal"
                      >
                        {label}
                      </Badge>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>{t("sync.totalRuns", { count: total })}</span>
                  <span className="flex items-center gap-1">
                    {t("sync.lastResult")}
                    <StatusChip status={lastResult?.status ?? null} />
                    {lastResult?.finished_at ? (
                      <span>· {formatTime(lastResult.finished_at)}</span>
                    ) : null}
                  </span>
                  {lastResult?.error ? (
                    <span
                      className="max-w-80 truncate text-destructive"
                      title={lastResult.error}
                    >
                      {lastResult.error}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    disabled={running || !task.enabled || !rcloneRunning}
                    onClick={requestRun}
                  >
                    <PlayIcon data-icon="inline-start" />
                    {t("sync.runNow")}
                  </Button>
                  {running ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (activeJob) {
                          void stopJob(activeJob.id).catch(() => undefined)
                        }
                      }}
                    >
                      <SquareIcon data-icon="inline-start" />
                      {t("sync.stop")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!task.enabled || !rcloneRunning}
                      onClick={requestDryRun}
                      title={t("sync.dryRun")}
                    >
                      <FlaskConicalIcon data-icon="inline-start" />
                      {t("sync.dryRun")}
                    </Button>
                  )}
                  {task.operation === "bisync" && !running ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!rcloneRunning}
                      onClick={requestResync}
                    >
                      <RefreshCcwIcon data-icon="inline-start" />
                      {t("sync.resyncAction")}
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {activeJob ? (
            <ActiveJobRow
              job={activeJob}
              onStop={() => void stopJob(activeJob.id).catch(() => undefined)}
            />
          ) : null}

          <section className="flex flex-col gap-3">
            <SectionHeading
              title={t("sync.runsTitle")}
              actions={
                <Badge variant="secondary" className="font-normal">
                  {total}
                </Badge>
              }
            />
            {fetchError ? (
              <ErrorNote onRetry={() => void fetchRuns(false)}>
                {fetchError}
              </ErrorNote>
            ) : loading && runs.length === 0 ? (
              <RunListSkeleton label={t("sync.loadingRuns")} />
            ) : runs.length === 0 ? (
              <EmptyHint>{t("sync.noRuns")}</EmptyHint>
            ) : (
              <>
                {runs.map((run) => (
                  <RunRow
                    key={run.id}
                    run={run}
                    expanded={expanded === run.id}
                    onToggle={() =>
                      setExpanded((current) =>
                        current === run.id ? null : run.id
                      )
                    }
                  />
                ))}
                {runs.length < total ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={loadingMore}
                    onClick={() => void fetchRuns(true)}
                  >
                    {loadingMore ? t("common.loading") : t("sync.loadMore")}
                  </Button>
                ) : null}
              </>
            )}
          </section>
        </>
      )}

      <RunConfirmDialog
        task={runConfirmOpen ? task : null}
        onClose={() => setRunConfirmOpen(false)}
        onConfirm={confirmRun}
      />
      <ResyncConfirmDialog
        task={resyncConfirmOpen ? task : null}
        onClose={() => setResyncConfirmOpen(false)}
        onConfirm={() => {
          if (!task) {
            return
          }
          setResyncConfirmOpen(false)
          void runTask(task.id, { resync: true }).catch(() => undefined)
        }}
      />
      <TaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        task={task}
        remotes={remotes}
      />
      <ConfirmNameDialog
        open={deleteOpen}
        title={t("sync.deleteTitle")}
        warning={t("sync.deleteWarning", { name: task?.name ?? "" })}
        expectedName={task?.name ?? null}
        confirmLabel={t("common.delete")}
        onOpenChange={setDeleteOpen}
        onConfirm={() => void confirmDelete()}
      >
        {/* 删除任务的 source/target，确认前核对影响哪条同步边。 */}
        {task ? (
          <EndpointSummary
            sourceLabel={t("sync.source")}
            source={endpointLabel(task.source)}
            targetLabel={t("sync.target")}
            target={endpointLabel(task.target)}
          />
        ) : null}
      </ConfirmNameDialog>
    </PageContainer>
  )
}
