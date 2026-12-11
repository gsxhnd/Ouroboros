import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { CloudIcon } from "lucide-react"
import { m, useReducedMotion } from "motion/react"

import { StatusChip } from "@/components/common/status-chip"
import {
  StatusButton,
  type StatusNode,
} from "@/components/overview/status-flow-node"
import { FlowParticles } from "@/components/overview/overview-effects"
import {
  Collapse,
  MOTION_DURATION,
  MOTION_EASE,
} from "@/components/motion/reveal"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { locatorLabel, operationLabel } from "@/lib/sync/labels"
import { TERMINAL_JOB_STATUSES } from "@/stores/sync-store"
import type { OverviewPulse } from "@/hooks/use-overview-pulse"
import type { RcloneStatus } from "@/lib/types"
import { cn } from "cn"

/**
 * 同步链路画布：rclone 是中心枢纽，左侧画正在运行的同步任务，
 * 右侧画已挂上的挂载；有流量时中轴连线是流动的虚线加穿行粒子。
 * 节点只由活跃对象生成，空闲时不编造端点。
 */
export function StatusFlowCard({
  status,
  pulse,
  onStopJob,
}: {
  status: RcloneStatus | null
  pulse: OverviewPulse | null
  onStopJob: (jobId: string) => void
}) {
  const { t } = useTranslation()
  const rcloneUp = status?.running ?? false

  const jobs = useMemo(
    () =>
      (pulse?.jobs ?? []).filter(
        (job) => !TERMINAL_JOB_STATUSES.has(job.status)
      ),
    [pulse?.jobs]
  )
  const mounts = useMemo(
    () => (pulse?.mounts ?? []).filter((mount) => mount.status === "mounted"),
    [pulse?.mounts]
  )
  const leftNodes = useMemo(() => jobs.map((job) => jobNode(job, t)), [jobs, t])
  const rightNodes = useMemo(() => mounts.map(mountNode), [mounts])
  const flowing = leftNodes.length + rightNodes.length > 0 && rcloneUp

  return (
    <Card className="overview-glow-card [--glow:var(--chart-2)]">
      <CardHeader>
        <CardTitle>{t("overview.flowTitle")}</CardTitle>
        <CardDescription>{t("overview.flowDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid min-w-0 grid-cols-[minmax(6rem,1fr)_4.5rem_minmax(6rem,1fr)] items-stretch justify-items-stretch gap-x-1">
          <div className="@container flex min-w-0 flex-col justify-center gap-2">
            {leftNodes.length > 0 ? (
              leftNodes.map((node, index) => (
                <StatusButton
                  key={node.id}
                  node={node}
                  side="left"
                  index={index}
                />
              ))
            ) : (
              <span className="self-center text-center text-xs text-muted-foreground">
                {t("overview.flowNoJobs")}
              </span>
            )}
          </div>
          <div className="relative flex items-center justify-center">
            <FlowTrack active={flowing} />
            <FlowParticles active={flowing} />
            <RcloneHub
              running={rcloneUp}
              offline={status === null}
              version={status?.version ?? null}
              label={t("overview.flowHub")}
              stoppedLabel={t("status.stopped")}
              offlineLabel={t("shell.offline")}
            />
          </div>
          <div className="@container flex min-w-0 flex-col justify-center gap-2">
            {rightNodes.length > 0 ? (
              rightNodes.map((node, index) => (
                <StatusButton
                  key={node.id}
                  node={node}
                  side="right"
                  index={index}
                />
              ))
            ) : (
              <span className="self-center text-center text-xs text-muted-foreground">
                {t("overview.flowNoMounts")}
              </span>
            )}
          </div>
        </div>

        {rcloneUp && leftNodes.length === 0 ? (
          <p className="text-center text-xs text-pretty text-muted-foreground">
            {t("overview.flowIdle")}
          </p>
        ) : null}

        <Collapse open={jobs.length > 0}>
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{t("sync.activeJobs")}</h3>
            <ul className="flex flex-col gap-1.5">
              {jobs.map((job, index) => (
                <ActiveJobRow
                  key={job.id}
                  job={job}
                  index={index}
                  onStop={() => onStopJob(job.id)}
                  operation={operationLabel(job, t)}
                  locator={`${locatorLabel(job.source)} → ${locatorLabel(job.target)}`}
                  stopLabel={t("sync.stop")}
                />
              ))}
            </ul>
          </div>
        </Collapse>
      </CardContent>
    </Card>
  )
}

function jobNode(
  job: OverviewPulse["jobs"][number],
  t: (key: string) => string
): StatusNode {
  return {
    id: job.id,
    icon: "sync",
    // 必须传真实的 t：这里渲染的是节点标题，StatusButton 不会再翻译一次。
    title: operationLabel(job, t),
    detail: `${locatorLabel(job.source)} → ${locatorLabel(job.target)}`,
    status: job.status,
  }
}

function mountNode(mount: OverviewPulse["mounts"][number]): StatusNode {
  return {
    id: mount.edge_id,
    icon: "mount",
    title: mount.source,
    detail: mount.target,
    status: mount.status,
  }
}

/** 活跃任务行：逐项滑入，底部进度条随 progress 平滑推进。 */
function ActiveJobRow({
  job,
  index,
  onStop,
  operation,
  locator,
  stopLabel,
}: {
  job: OverviewPulse["jobs"][number]
  index: number
  onStop: () => void
  operation: string
  locator: string
  stopLabel: string
}) {
  const reduced = useReducedMotion()
  const percentage = Math.min(100, Math.max(0, job.progress.percentage))
  return (
    <m.li
      className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-muted/50 px-3 py-2"
      initial={reduced ? false : { opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      whileHover={reduced ? undefined : { x: 2 }}
      transition={{
        duration: MOTION_DURATION.base,
        ease: MOTION_EASE,
        delay: reduced ? 0 : index * 0.05,
      }}
    >
      <div className="flex min-w-0 items-center gap-2">
        <StatusChip status={job.status} />
        <span className="min-w-0 flex-1 truncate text-xs">
          <span className="font-medium">{operation}</span>
          <span className="text-muted-foreground"> · {locator}</span>
        </span>
        <button
          type="button"
          className="shrink-0 text-xs font-medium text-muted-foreground transition-colors hover:text-destructive"
          onClick={onStop}
        >
          {stopLabel}
        </button>
      </div>
      <div
        className="h-1 overflow-hidden rounded-full bg-foreground/10"
        role="progressbar"
        aria-valuenow={Math.round(percentage)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <m.div
          className="h-full rounded-full bg-linear-to-r from-chart-2 to-chart-1"
          initial={reduced ? false : { width: 0 }}
          animate={{ width: `${percentage}%` }}
          transition={{
            duration: reduced ? 0 : MOTION_DURATION.slow,
            ease: MOTION_EASE,
          }}
        />
      </div>
    </m.li>
  )
}

/** 中央 rclone 节点：运行时呼吸 + 卫星轨道，停止时警示色，离线时变灰红。 */
function RcloneHub({
  running,
  offline,
  version,
  label,
  stoppedLabel,
  offlineLabel,
}: {
  running: boolean
  offline: boolean
  version: string | null
  label: string
  stoppedLabel: string
  offlineLabel: string
}) {
  const reduced = useReducedMotion()
  const state = offline ? "offline" : running ? "running" : "stopped"
  const stateLabel = offline ? offlineLabel : running ? label : stoppedLabel
  const animated = running && !reduced
  return (
    <div
      className="relative flex w-16 flex-col items-center gap-1"
      role="img"
      aria-label={`${label} · ${stateLabel}`}
    >
      <span className="relative grid size-11 place-items-center">
        {animated ? (
          <span
            aria-hidden
            className="overview-hub-orbit absolute -inset-1.5 rounded-full border border-dashed border-primary/35"
          />
        ) : null}
        <m.span
          className={cn(
            "relative flex size-11 items-center justify-center rounded-full ring-1 transition-colors",
            running && "status-live [--status-live:var(--chart-1)]",
            state === "running" && "bg-primary/10 text-primary ring-primary/40",
            state === "stopped" &&
              "bg-warning/10 text-warning-foreground ring-warning/40",
            state === "offline" &&
              "bg-destructive/10 text-destructive-foreground ring-destructive/40"
          )}
          animate={animated ? { scale: [1, 1.06, 1] } : { scale: 1 }}
          transition={
            animated
              ? { duration: 2.8, repeat: Infinity, ease: "easeInOut" }
              : { duration: MOTION_DURATION.fast }
          }
        >
          <CloudIcon className="size-5" aria-hidden />
        </m.span>
      </span>
      <span className="text-[11px] leading-none font-medium text-muted-foreground">
        {label}
      </span>
      {version ? (
        <span
          className="max-w-16 truncate text-[11px] leading-none text-muted-foreground/70"
          title={version}
        >
          {version}
        </span>
      ) : null}
    </div>
  )
}

/** 中轴连线：有流量时是流动的虚线，空闲时是一根淡线。 */
function FlowTrack({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 64 12"
      preserveAspectRatio="none"
      className={cn("h-1 w-full", active ? "text-chart-1" : "text-border")}
      aria-hidden
    >
      <line
        x1="0"
        y1="6"
        x2="64"
        y2="6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={active ? "5 5" : undefined}
        opacity={active ? undefined : 0.6}
        className={active ? "flow-dash" : undefined}
      />
    </svg>
  )
}
