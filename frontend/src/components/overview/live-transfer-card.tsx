import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { AreaChart } from "@/components/charts/area-chart"
import { AnimatedValue } from "@/components/motion/reveal"
import { LivePulse } from "@/components/overview/overview-effects"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { useSpeedSamples } from "@/hooks/use-speed-samples"
import { formatBytes } from "@/lib/format"
import { locatorLabel, operationLabel } from "@/lib/sync/labels"
import type { SpeedJob } from "@/lib/sync/speed-samples"
import { TERMINAL_JOB_STATUSES } from "@/stores/sync-store"
import type { JobSnapshot } from "@/lib/types"

/**
 * 概览的实时吞吐图：正在运行的任务按时间攒出速度曲线，
 * 任务结束或停止后曲线在时间窗内淡出。与任务页的速度图共用采样逻辑。
 * 顶部补一条随数值缓动的当前总速度与 LIVE 脉冲。
 */
export function LiveTransferCard({ jobs }: { jobs: JobSnapshot[] }) {
  const { t } = useTranslation()
  const liveJobs = useMemo(() => speedJobs(jobs, t), [jobs, t])
  const series = useSpeedSamples(liveJobs)
  const totalSpeed = useMemo(
    () => liveJobs.reduce((sum, job) => sum + job.speed, 0),
    [liveJobs]
  )

  return (
    <Card className="overview-glow-card [--glow:var(--chart-3)]">
      <CardHeader>
        <CardTitle>{t("overview.liveTitle")}</CardTitle>
        <CardDescription>{t("overview.liveDescription")}</CardDescription>
        <CardAction className="self-center">
          <LivePulse active={liveJobs.length > 0} label={t("overview.live")} />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-baseline gap-1.5">
          <AnimatedValue
            value={totalSpeed}
            format={formatBytes}
            className="text-xl leading-none font-semibold tracking-tight"
          />
          <span className="text-xs text-muted-foreground">/s</span>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {t("overview.statRunning")} {liveJobs.length}
          </span>
        </div>
        <AreaChart
          series={series}
          formatY={(value) => `${formatBytes(value)}/s`}
          ariaLabel={t("sync.speedAria")}
          empty={t("sync.speedWaiting")}
        />
      </CardContent>
    </Card>
  )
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
