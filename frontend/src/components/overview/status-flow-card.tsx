import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { CloudIcon } from "lucide-react"

import { StatusChip } from "@/components/common/status-chip"
import { StatusButton } from "@/components/overview/status-flow-node"
import { Collapse } from "@/components/motion/reveal"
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
import type { StatusNode } from "@/components/overview/status-flow-node"
import { cn } from "cn"

/**
 * 同步链路画布：rclone 是中心枢纽，左侧画正在运行的同步任务，
 * 右侧画已挂上的挂载；有流量时中轴连线是流动的虚线。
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
  const leftNodes = useMemo(() => jobs.map(jobNode), [jobs])
  const rightNodes = useMemo(() => mounts.map(mountNode), [mounts])
  const flowing = leftNodes.length + rightNodes.length > 0 && rcloneUp

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("overview.flowTitle")}</CardTitle>
        <CardDescription>{t("overview.flowDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid min-w-0 grid-cols-[minmax(6rem,1fr)_4.5rem_minmax(6rem,1fr)] items-stretch justify-items-stretch gap-x-1">
          <div className="flex min-w-0 flex-col justify-center gap-2">
            {leftNodes.length > 0 ? (
              leftNodes.map((node) => (
                <StatusButton key={node.id} node={node} />
              ))
            ) : (
              <span className="self-center text-center text-xs text-muted-foreground">
                {t("overview.flowNoJobs")}
              </span>
            )}
          </div>
          <div className="relative flex items-center justify-center">
            <FlowTrack active={flowing} />
            <RcloneHub
              running={rcloneUp}
              offline={status === null}
              version={status?.version ?? null}
              label={t("overview.flowHub")}
              stoppedLabel={t("status.stopped")}
              offlineLabel={t("shell.offline")}
            />
          </div>
          <div className="flex min-w-0 flex-col justify-center gap-2">
            {rightNodes.length > 0 ? (
              rightNodes.map((node) => (
                <StatusButton key={node.id} node={node} />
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
              {jobs.map((job) => (
                <li
                  key={job.id}
                  className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 px-3 py-2"
                >
                  <StatusChip status={job.status} />
                  <span className="min-w-0 flex-1 truncate text-xs">
                    <span className="font-medium">
                      {operationLabel(job, t)}
                    </span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {locatorLabel(job.source)} → {locatorLabel(job.target)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="shrink-0 text-xs font-medium text-muted-foreground transition-colors hover:text-destructive"
                    onClick={() => onStopJob(job.id)}
                  >
                    {t("sync.stop")}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Collapse>
      </CardContent>
    </Card>
  )
}

function jobNode(job: OverviewPulse["jobs"][number]): StatusNode {
  return {
    id: job.id,
    icon: "sync",
    title: operationLabel(job, (key) => key),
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

/** 中央 rclone 节点：运行时呼吸，停止时警示色，服务离线时变灰红。 */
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
  const state = offline ? "offline" : running ? "running" : "stopped"
  const stateLabel = offline ? offlineLabel : running ? label : stoppedLabel
  return (
    <div
      className="relative flex w-16 flex-col items-center gap-1"
      role="img"
      aria-label={`${label} · ${stateLabel}`}
    >
      <span
        className={cn(
          "flex size-11 items-center justify-center rounded-full ring-1 transition-colors",
          running && "status-live [--status-live:var(--chart-1)]",
          state === "running" && "bg-primary/10 text-primary ring-primary/40",
          state === "stopped" &&
            "bg-warning/10 text-warning-foreground ring-warning/40",
          state === "offline" &&
            "bg-destructive/10 text-destructive ring-destructive/40"
        )}
      >
        <CloudIcon className="size-5" aria-hidden />
      </span>
      <span className="text-[10px] leading-none font-medium text-muted-foreground">
        {label}
      </span>
      {version ? (
        <span
          className="max-w-16 truncate text-[10px] leading-none text-muted-foreground/70"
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
