import type { ReactElement } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router"
import {
  ArrowUpRightIcon,
  BinaryIcon,
  ChevronDownIcon,
  CodeIcon,
  FileTextIcon,
  LinkIcon,
  MonitorIcon,
  NetworkIcon,
  PlayIcon,
  SquareIcon,
} from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import { cn } from "cn"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  ConnectionStatusLights,
  type OrbState,
} from "@/components/overview/overview-effects"
import { MOTION_EASE } from "@/components/motion/reveal"
import { translateOr } from "@/i18n/lookup"
import { useRcloneStore } from "@/stores/rclone-store"
import type { RcloneStatus } from "@/lib/types"

/**
 * 顶栏常驻的 rclone 状态入口：三段状态灯 + 版本，点开后按需查看连接详情、
 * 启停服务和二进制设置。数据只读全局 store，轮询仍由 AppShell 统一负责。
 */
export function RcloneStatusChip() {
  const { t, i18n } = useTranslation()
  const status = useRcloneStore((state) => state.status)
  const busy = useRcloneStore((state) => state.busy)
  const start = useRcloneStore((state) => state.start)
  const stop = useRcloneStore((state) => state.stop)

  const state: OrbState =
    status === null ? "offline" : status.running ? "running" : "stopped"
  const statusLabel =
    status === null
      ? t("shell.offline")
      : t(status.running ? "status.running" : "status.stopped")
  const facts = connectionFacts(status, t, i18n)
  const modeBadge: ReactElement | null = status?.mode ? (
    <Badge variant="outline" className="shrink-0">
      {translateOr(i18n, `overview.mode.${status.mode}`, status.mode)}
    </Badge>
  ) : null

  return (
    <Popover>
      <PopoverTrigger
        aria-label={t("shell.rcloneStatus")}
        className="group flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 py-0.5 pr-2 pl-1 text-[11px] font-medium transition-colors hover:border-primary/40 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <ConnectionStatusLights
          state={state}
          label={statusLabel}
          size="sm"
          decorative
        />
        <span>rclone</span>
        {status?.version ? (
          <span className="hidden max-w-20 truncate font-mono text-[10px] font-normal text-muted-foreground lg:inline">
            {status.version}
          </span>
        ) : null}
        <ChevronDownIcon
          className="size-3 text-muted-foreground transition-transform duration-200 group-hover:translate-y-0.5"
          aria-hidden
        />
      </PopoverTrigger>

      <PopoverContent
        align="center"
        sideOffset={10}
        className="w-[min(90vw,21rem)] p-2.5"
      >
        <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-2 ring-1 ring-foreground/5">
          <ConnectionStatusLights state={state} label={statusLabel} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">
              {t("overview.connectionTitle")}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {statusLabel}
            </p>
          </div>
          {modeBadge}
        </div>

        <Separator className="my-2.5" />
        <dl className="grid gap-0.5">
          {facts.map((fact, index) => (
            <FactItem
              key={fact.label}
              fact={fact}
              index={index}
              last={index === facts.length - 1}
            />
          ))}
        </dl>
        <Separator className="my-2.5" />

        <div className="flex gap-2">
          <Button
            size="sm"
            className="flex-1"
            disabled={busy || status === null || status.running}
            onClick={() => void start()}
          >
            <PlayIcon data-icon="inline-start" />
            {t("overview.startOrConnect")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            disabled={busy || status === null || !status.running}
            onClick={() => void stop()}
          >
            <SquareIcon data-icon="inline-start" />
            {t("common.stop")}
          </Button>
        </div>

        <Link
          to="/settings/binary"
          className="group/link mt-2.5 flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <span className="truncate">{t("overview.binaryMovedHint")}</span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground">
            {t("nav.settings")}
            <ArrowUpRightIcon className="size-3 transition-transform duration-200 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
          </span>
        </Link>
      </PopoverContent>
    </Popover>
  )
}

type ConnectionFact = {
  label: string
  value: string
  icon: "binary" | "address" | "config" | "system" | "go" | "linking"
}

/** 连接信息行：小图标 + 标签 + 右对齐的单行值，长路径截断、悬停看全。 */
function FactItem({
  fact,
  index,
  last,
}: {
  fact: ConnectionFact
  index: number
  last: boolean
}) {
  const reduced = useReducedMotion()
  return (
    <motion.div
      className={cn(
        "group/fact flex min-w-0 items-center gap-2 rounded px-1 py-1.5 transition-colors hover:bg-muted/50",
        !last && "border-b border-border/60"
      )}
      initial={reduced ? false : { opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{
        duration: 0.3,
        ease: MOTION_EASE,
        delay: reduced ? 0 : 0.04 + index * 0.03,
      }}
    >
      <span className="grid size-5 shrink-0 place-items-center rounded bg-primary/10 text-primary">
        <FactIcon icon={fact.icon} />
      </span>
      <dt className="shrink-0 text-[10px] leading-none text-muted-foreground">
        {fact.label}
      </dt>
      <dd
        className="min-w-0 flex-1 truncate text-right font-mono text-[11px] leading-none text-foreground/90"
        title={fact.value}
      >
        {fact.value}
      </dd>
    </motion.div>
  )
}

function FactIcon({ icon }: { icon: ConnectionFact["icon"] }) {
  const className = "size-3"
  switch (icon) {
    case "binary":
      return <BinaryIcon className={className} aria-hidden />
    case "address":
      return <NetworkIcon className={className} aria-hidden />
    case "config":
      return <FileTextIcon className={className} aria-hidden />
    case "system":
      return <MonitorIcon className={className} aria-hidden />
    case "go":
      return <CodeIcon className={className} aria-hidden />
    case "linking":
      return <LinkIcon className={className} aria-hidden />
  }
}

function connectionFacts(
  status: RcloneStatus | null,
  t: (key: string) => string,
  i18n: { exists: (key: string) => boolean; t: (key: string) => string }
): ConnectionFact[] {
  const system = [status?.os, status?.arch].filter(Boolean).join("/")
  const systemLine = [system, status?.os_version].filter(Boolean).join(" · ")
  const linkFallback = status?.linking ?? ""
  return [
    {
      icon: "binary",
      label: t("overview.factBinary"),
      value: status?.binary || "—",
    },
    {
      icon: "address",
      label: t("overview.factRcAddress"),
      value: status?.endpoint || t("overview.factRcAuto"),
    },
    {
      icon: "config",
      label: t("overview.factConfig"),
      value: status?.config || t("overview.factConfigDefault"),
    },
    {
      icon: "system",
      label: t("overview.factSystem"),
      value: systemLine || t("overview.afterConnect"),
    },
    {
      icon: "go",
      label: t("overview.factGo"),
      value: status?.go_version || t("overview.afterConnect"),
    },
    {
      icon: "linking",
      label: t("overview.factLinking"),
      value: status?.linking
        ? translateOr(i18n, `overview.link.${status.linking}`, linkFallback)
        : t("overview.afterConnect"),
    },
  ]
}
