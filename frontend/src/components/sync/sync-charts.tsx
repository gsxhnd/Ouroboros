import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { AreaChart } from "@/components/charts/area-chart"
import { DonutChart, type DonutSlice } from "@/components/charts/donut-chart"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { useSpeedSamples } from "@/hooks/use-speed-samples"
import { locatorLabel, operationLabel } from "@/lib/sync/labels"
import type { SpeedJob } from "@/lib/sync/speed-samples"
import { TERMINAL_JOB_STATUSES } from "@/stores/sync-store"
import { formatBytes } from "@/lib/format"
import type { JobSnapshot, SyncOperation, SyncTask } from "@/lib/types"

const OPERATIONS: SyncOperation[] = ["sync", "copy", "move", "bisync"]

/** 任务列表上方：操作占比，以及正在运行的任务的实时速度。 */
export function SyncCharts({
  tasks,
  jobs,
}: {
  tasks: SyncTask[]
  jobs: JobSnapshot[]
}) {
  const { t } = useTranslation()
  const slices = useMemo(() => operationSlices(tasks, t), [tasks, t])
  const liveJobs = useMemo(() => speedJobs(jobs, t), [jobs, t])
  const samples = useSpeedSamples(liveJobs)

  return (
    <div className="grid gap-3 lg:grid-cols-[17.5rem_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>{t("sync.mixTitle")}</CardTitle>
          <CardDescription>{t("sync.mixDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <DonutChart slices={slices} centerLabel={t("sync.taskList")} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("sync.speedTitle")}</CardTitle>
          <CardDescription>{t("sync.speedDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <AreaChart
            series={samples}
            formatY={(value) => `${formatBytes(value)}/s`}
            ariaLabel={t("sync.speedAria")}
            empty={t("sync.speedWaiting")}
          />
        </CardContent>
      </Card>
    </div>
  )
}

function operationSlices(
  tasks: SyncTask[],
  t: (key: string) => string
): DonutSlice[] {
  const counts = new Map<SyncOperation, number>()
  for (const task of tasks) {
    counts.set(task.operation, (counts.get(task.operation) ?? 0) + 1)
  }
  return OPERATIONS.map((operation) => ({
    id: operation,
    label: operationLabel({ operation }, t),
    value: counts.get(operation) ?? 0,
  }))
}

function speedJobs(
  jobs: JobSnapshot[],
  t: (key: string) => string
): SpeedJob[] {
  return jobs
    .filter((job) => !TERMINAL_JOB_STATUSES.has(job.status))
    .map((job) => ({
      id: job.id,
      label: `${operationLabel(job, t)} · ${locatorLabel(job.source)}`,
      speed: job.progress.speed,
      active: true,
    }))
}
