import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { motion, useReducedMotion } from "motion/react"

import { DonutChart, type DonutSlice } from "@/components/charts/donut-chart"
import { Appear, CountUp, MOTION_EASE } from "@/components/motion/reveal"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { TERMINAL_JOB_STATUSES } from "@/stores/sync-store"
import type { OverviewPulse } from "@/hooks/use-overview-pulse"
import type { SyncTask } from "@/lib/types"

/**
 * 概览上的工作区脉搏：任务数、正在跑的传输、已挂上的挂载，
 * 以及各任务最近一次结果的分布。数字来自现有接口，不编造历史。
 * 快照由概览页统一拉取（use-overview-pulse），这里只做汇总与画图。
 */
export function ActivityCard({ pulse }: { pulse: OverviewPulse }) {
  const { t } = useTranslation()
  const reduced = useReducedMotion()

  const slices = useMemo(() => outcomeSlices(pulse.tasks, t), [pulse.tasks, t])

  const running = pulse.jobs.filter(
    (job) => !TERMINAL_JOB_STATUSES.has(job.status)
  ).length
  const mounted = pulse.mounts.filter(
    (mount) => mount.status === "mounted"
  ).length

  return (
    <Appear className="min-w-0">
      <Card className="overview-glow-card h-full [--glow:var(--chart-4)]">
        <CardHeader className="relative">
          <CardTitle>{t("overview.pulseTitle")}</CardTitle>
          <CardDescription>{t("overview.pulseDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="relative flex h-full flex-col gap-5">
          <dl className="grid grid-cols-3 gap-3">
            <Stat
              label={t("overview.statTasks")}
              value={pulse.tasks.length}
              index={0}
              reduced={Boolean(reduced)}
            />
            <Stat
              label={t("overview.statRunning")}
              value={running}
              index={1}
              reduced={Boolean(reduced)}
            />
            <Stat
              label={t("overview.statMounted")}
              value={mounted}
              index={2}
              reduced={Boolean(reduced)}
            />
          </dl>
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">
              {t("overview.outcomesTitle")}
            </h3>
            <motion.div
              className="min-w-0"
              animate={reduced ? undefined : { y: [0, -3, 0] }}
              transition={
                reduced
                  ? undefined
                  : { duration: 6, repeat: Infinity, ease: "easeInOut" }
              }
            >
              <DonutChart
                slices={slices}
                centerLabel={t("overview.outcomesTitle")}
                empty={t("overview.outcomesEmpty")}
                className="flex-col sm:flex-col"
              />
            </motion.div>
          </div>
        </CardContent>
      </Card>
    </Appear>
  )
}

function Stat({
  label,
  value,
  index,
  reduced,
}: {
  label: string
  value: number
  index: number
  reduced: boolean
}) {
  return (
    <motion.div
      className="overview-stat flex flex-col gap-1 rounded-lg bg-muted/50 px-3 py-2.5 hover:bg-muted"
      initial={reduced ? false : { opacity: 0, y: 10, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{
        duration: 0.36,
        ease: MOTION_EASE,
        delay: reduced ? 0 : 0.08 + index * 0.06,
      }}
    >
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight">
        <CountUp value={value} />
      </dd>
    </motion.div>
  )
}

function outcomeSlices(
  tasks: SyncTask[],
  t: (key: string) => string
): DonutSlice[] {
  let succeeded = 0
  let failed = 0
  let other = 0
  let never = 0
  for (const task of tasks) {
    const status = task.last_result?.status
    if (!status) {
      never += 1
    } else if (status === "succeeded") {
      succeeded += 1
    } else if (status === "failed" || status === "partial_failed") {
      failed += 1
    } else {
      other += 1
    }
  }
  return [
    { id: "succeeded", label: t("overview.sliceSucceeded"), value: succeeded },
    { id: "failed", label: t("overview.sliceFailed"), value: failed },
    { id: "other", label: t("overview.sliceOther"), value: other },
    { id: "never", label: t("overview.sliceNever"), value: never },
  ]
}
