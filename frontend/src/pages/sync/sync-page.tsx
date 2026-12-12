import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router"
import { PlusIcon, FolderSyncIcon, SearchIcon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { ConfirmNameDialog } from "@/components/common/confirm-name-dialog"
import { EmptyHint, ErrorNote, WarningNote } from "@/components/common/notes"
import { CardListSkeleton } from "@/components/common/skeletons"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { SelectField } from "@/components/common/select-field"
import {
  PageContainer,
  PageHeader,
  SectionHeading,
} from "@/components/common/page-header"
import { TaskDialog } from "@/components/sync/task-dialog"
import {
  ResyncConfirmDialog,
  RunConfirmDialog,
} from "@/components/sync/confirm-dialogs"
import { ActiveJobRow } from "@/components/common/job-rows"
import { SyncCharts } from "@/components/sync/sync-charts"
import { TaskCard } from "@/components/sync/task-card"
import { Collapse, PAGE_GAP, Stagger } from "@/components/motion/reveal"
import { EndpointSummary } from "@/components/common/endpoint-pair"
import {
  bisyncNeedsResync,
  endpointLabel,
  isFailureStatus,
} from "@/lib/sync/labels"
import {
  filterTasks,
  sortTasks,
  type TaskOperationFilter,
  type TaskSort,
} from "@/lib/sync/task-list-filter"
import { useRunsStore } from "@/stores/runs-store"
import { call } from "@/lib/http/client"
import type { RemoteInfo, SyncTask } from "@/lib/types"
import { useRcloneStore } from "@/stores/rclone-store"
import {
  TERMINAL_JOB_STATUSES,
  subscribeSyncJobs,
  useSyncStore,
} from "@/stores/sync-store"
import { cn } from "cn"

/** 任务页顶部的紧凑统计块：颜色只作区分，数字本身承担信息。 */
function StatTile({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone: "primary" | "success" | "warning" | "destructive"
}) {
  const dot = {
    primary: "bg-primary",
    success: "bg-success",
    warning: "bg-warning",
    destructive: "bg-destructive",
  }[tone]
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border/70 bg-muted/25 px-3 py-2">
      <span className={cn("size-2 shrink-0 rounded-full", dot)} aria-hidden />
      <div className="min-w-0">
        <p className="truncate text-[11px] leading-none text-muted-foreground">
          {label}
        </p>
        <p className="mt-1 text-lg leading-none font-semibold tabular-nums">
          {value}
        </p>
      </div>
    </div>
  )
}

export function SyncPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const tasks = useSyncStore((state) => state.tasks)
  const loaded = useSyncStore((state) => state.loaded)
  const loadError = useSyncStore((state) => state.error)
  const jobs = useSyncStore((state) => state.jobs)
  const load = useSyncStore((state) => state.load)
  const deleteTask = useSyncStore((state) => state.deleteTask)
  const patchTask = useSyncStore((state) => state.patchTask)
  const runTask = useSyncStore((state) => state.runTask)
  const stopJob = useSyncStore((state) => state.stopJob)
  const latestRuns = useRunsStore((state) => state.latest)
  const loadLatest = useRunsStore((state) => state.loadLatest)
  const rcloneRunning = useRcloneStore(
    (state) => state.status?.running ?? false
  )

  const [remotes, setRemotes] = useState<RemoteInfo[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<SyncTask | null>(null)
  const [query, setQuery] = useState("")
  const [operationFilter, setOperationFilter] =
    useState<TaskOperationFilter>("all")
  const [sort, setSort] = useState<TaskSort>("default")
  const [runConfirm, setRunConfirm] = useState<SyncTask | null>(null)
  const [resyncConfirm, setResyncConfirm] = useState<SyncTask | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState<SyncTask | null>(null)

  useEffect(() => {
    void load()
    void loadLatest()
    void call<{ remotes: RemoteInfo[] }>("/api/remotes")
      .then((data) => setRemotes(data.remotes))
      .catch(() => setRemotes([]))
    return subscribeSyncJobs()
  }, [load, loadLatest])

  const activeJobs = useMemo(
    () => jobs.filter((job) => !TERMINAL_JOB_STATUSES.has(job.status)),
    [jobs]
  )

  const stats = useMemo(
    () => ({
      tasks: tasks.length,
      running: activeJobs.length,
      enabled: tasks.filter((task) => task.enabled).length,
      failed: tasks.filter((task) => isFailureStatus(task.last_result?.status))
        .length,
    }),
    [tasks, activeJobs]
  )

  const visibleTasks = useMemo(
    () => sortTasks(filterTasks(tasks, query, operationFilter), sort),
    [tasks, query, operationFilter, sort]
  )
  const filtering = query.trim() !== "" || operationFilter !== "all"

  const clearFilters = () => {
    setQuery("")
    setOperationFilter("all")
    setSort("default")
  }

  const requestRun = (task: SyncTask) => {
    if (task.destructive) {
      setRunConfirm(task)
      return
    }
    runTask(task.id).then(
      () => toast.success(t("sync.runStarted", { name: task.name })),
      () => undefined
    )
  }

  // 预演运行不改动数据，直接执行；bisync 的预演没有意义（后端同样不接受），
  // 这里按普通单向任务对待，resync 语义不适用。
  const requestDryRun = (task: SyncTask) => {
    runTask(task.id, { dryRun: true }).then(
      () => toast.success(t("sync.dryRunStarted", { name: task.name })),
      () => undefined
    )
  }

  const confirmRun = async (task: SyncTask) => {
    setRunConfirm(null)
    const resync = bisyncNeedsResync(task)
    try {
      await runTask(task.id, { resync })
    } catch {
      return
    }
    toast.success(
      t(resync ? "sync.resyncStarted" : "sync.runStarted", { name: task.name })
    )
  }

  const requestResync = (task: SyncTask) => {
    // resync 会双向传播删除，无论上次结果如何都先确认（与首次运行一致），
    // 不允许“上次成功后”静默直发。
    setResyncConfirm(task)
  }

  const stopTask = (task: SyncTask) => {
    const job = jobs.find(
      (item) =>
        item.edge_id === task.id && !TERMINAL_JOB_STATUSES.has(item.status)
    )
    if (job) {
      stopJob(job.id).catch(() => undefined)
    }
  }

  const confirmDelete = async (task: SyncTask) => {
    setDeleteConfirm(null)
    try {
      await deleteTask(task.id)
    } catch {
      return
    }
    toast.success(t("sync.deleteDone", { name: task.name }))
  }

  return (
    <PageContainer>
      <PageHeader
        title={t("sync.title")}
        description={t("sync.subtitle")}
        actions={
          <Button
            onClick={() => {
              setEditing(null)
              setDialogOpen(true)
            }}
          >
            <PlusIcon data-icon="inline-start" />
            {t("sync.newTask")}
          </Button>
        }
      />

      {!rcloneRunning ? (
        <WarningNote>{t("sync.rcloneOffline")}</WarningNote>
      ) : null}

      {loaded && tasks.length > 0 ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatTile
              label={t("sync.statTasks")}
              value={stats.tasks}
              tone="primary"
            />
            <StatTile
              label={t("sync.statRunning")}
              value={stats.running}
              tone="success"
            />
            <StatTile
              label={t("sync.statEnabled")}
              value={stats.enabled}
              tone="warning"
            />
            <StatTile
              label={t("sync.statFailed")}
              value={stats.failed}
              tone="destructive"
            />
          </div>
          <SyncCharts tasks={tasks} jobs={jobs} />
        </>
      ) : null}

      <Collapse
        open={activeJobs.length > 0}
        gap={PAGE_GAP}
        className="flex flex-col gap-3"
      >
        <SectionHeading
          title={t("sync.activeJobs")}
          actions={
            <Badge variant="secondary" className="font-normal">
              {activeJobs.length}
            </Badge>
          }
        />
        <Stagger>
          {activeJobs.map((job) => (
            <ActiveJobRow
              key={job.id}
              job={job}
              onStop={() => void stopJob(job.id).catch(() => undefined)}
            />
          ))}
        </Stagger>
      </Collapse>

      <section className="flex flex-col gap-3">
        <SectionHeading
          title={t("sync.taskList")}
          actions={
            <Badge variant="secondary" className="font-normal">
              {filtering
                ? `${visibleTasks.length}/${tasks.length}`
                : tasks.length}
            </Badge>
          }
        />
        {loaded && tasks.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup className="w-full sm:w-64">
              <InputGroupAddon>
                <SearchIcon />
              </InputGroupAddon>
              <InputGroupInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("sync.searchPlaceholder")}
                aria-label={t("sync.searchPlaceholder")}
              />
            </InputGroup>
            <SelectField<TaskOperationFilter>
              className="w-full sm:w-36"
              value={operationFilter}
              onChange={setOperationFilter}
              options={[
                { value: "all", label: t("sync.allOperations") },
                { value: "sync", label: t("sync.opSync") },
                { value: "copy", label: t("sync.opCopy") },
                { value: "move", label: t("sync.opMove") },
                { value: "bisync", label: t("sync.opBisync") },
              ]}
            />
            <SelectField<TaskSort>
              className="w-full sm:w-36"
              value={sort}
              onChange={setSort}
              options={[
                { value: "default", label: t("sync.sortDefault") },
                { value: "name", label: t("sync.sortName") },
                { value: "next_run", label: t("sync.sortNextRun") },
              ]}
            />
            {filtering || sort !== "default" ? (
              <Button size="sm" variant="ghost" onClick={clearFilters}>
                <XIcon data-icon="inline-start" />
                {t("sync.clearFilters")}
              </Button>
            ) : null}
          </div>
        ) : null}
        {!loaded ? (
          <CardListSkeleton label={t("sync.loading")} />
        ) : loadError ? (
          <ErrorNote onRetry={() => void load()}>{loadError}</ErrorNote>
        ) : tasks.length === 0 ? (
          <EmptyHint
            icon={<FolderSyncIcon />}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setEditing(null)
                  setDialogOpen(true)
                }}
              >
                <PlusIcon data-icon="inline-start" />
                {t("sync.newTask")}
              </Button>
            }
          >
            {t("sync.empty")}
          </EmptyHint>
        ) : visibleTasks.length === 0 ? (
          <EmptyHint
            action={
              <Button variant="outline" onClick={clearFilters}>
                <XIcon data-icon="inline-start" />
                {t("sync.clearFilters")}
              </Button>
            }
          >
            {t("sync.noMatches")}
          </EmptyHint>
        ) : (
          <Stagger>
            {visibleTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                jobs={jobs}
                latest={latestRuns[task.id] ?? null}
                rcloneReady={rcloneRunning}
                onOpen={() => navigate(`/tasks/${task.id}`)}
                onRun={() => requestRun(task)}
                onDryRun={() => requestDryRun(task)}
                onEdit={() => {
                  setEditing(task)
                  setDialogOpen(true)
                }}
                onDelete={() => setDeleteConfirm(task)}
                onToggleEnabled={(enabled) =>
                  void patchTask(task.id, { enabled })
                }
                onResync={() => requestResync(task)}
                onStop={() => stopTask(task)}
              />
            ))}
          </Stagger>
        )}
      </section>

      <TaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        task={editing}
        remotes={remotes}
      />

      <RunConfirmDialog
        task={runConfirm}
        onClose={() => setRunConfirm(null)}
        onConfirm={() => {
          if (runConfirm) {
            void confirmRun(runConfirm)
          }
        }}
      />

      <ResyncConfirmDialog
        task={resyncConfirm}
        onClose={() => setResyncConfirm(null)}
        onConfirm={() => {
          const task = resyncConfirm
          setResyncConfirm(null)
          if (task) {
            void runTask(task.id, { resync: true }).catch(() => undefined)
          }
        }}
      />

      <ConfirmNameDialog
        open={deleteConfirm !== null}
        title={t("sync.deleteTitle")}
        warning={t("sync.deleteWarning", {
          name: deleteConfirm?.name ?? "",
        })}
        expectedName={deleteConfirm?.name ?? null}
        confirmLabel={t("common.delete")}
        onOpenChange={(open) => !open && setDeleteConfirm(null)}
        onConfirm={() => {
          if (deleteConfirm) {
            void confirmDelete(deleteConfirm)
          }
        }}
      >
        {/* 删除任务的 source/target，确认前核对影响哪条同步边。 */}
        {deleteConfirm ? (
          <EndpointSummary
            sourceLabel={t("sync.source")}
            source={endpointLabel(deleteConfirm.source)}
            targetLabel={t("sync.target")}
            target={endpointLabel(deleteConfirm.target)}
          />
        ) : null}
      </ConfirmNameDialog>
    </PageContainer>
  )
}
