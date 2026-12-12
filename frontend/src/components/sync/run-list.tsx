import { useTranslation } from "react-i18next"
import { ChevronDownIcon, CopyIcon } from "lucide-react"
import { toast } from "sonner"

import { StatusChip } from "@/components/common/status-chip"
import { Button } from "@/components/ui/button"
import { ChangeTree } from "@/components/sync/change-tree"
import { Collapse } from "@/components/motion/reveal"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import {
  locatorLabel,
  operationLabel,
  transferActionLabel,
  triggerLabel,
} from "@/lib/sync/labels"
import type { SyncRun } from "@/lib/types"
import { formatBytes, formatTime, runDuration } from "@/lib/format"
import { cn } from "cn"

/** 单条执行记录的展开详情：错误、失败文件、统计与端点。 */
function RunDetail({ run }: { run: SyncRun }) {
  const { t } = useTranslation()
  const stats = run.stats
  const log = run.log ?? []
  // 同名同错误同动作的条目会重复：按出现次数去重生成 key，
  // 既唯一也不用数组索引（索引作 key 会让展开态在列表变化时错位）。
  const keyCounts = new Map<string, number>()
  const keyedLog = log.map((entry) => {
    const base = `${entry.name}:${entry.error ?? ""}:${entry.what ?? ""}`
    const seen = keyCounts.get(base) ?? 0
    keyCounts.set(base, seen + 1)
    return { entry, key: seen === 0 ? base : `${base}#${seen}` }
  })

  const copyError = async () => {
    if (!run.error) {
      return
    }
    try {
      await navigator.clipboard.writeText(run.error)
      toast.success(t("common.errorCopied"))
    } catch {
      toast.error(t("errors.requestFailed"))
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t px-4 py-3 text-xs">
      {run.error ? (
        <div className="flex items-start gap-2 rounded-md bg-destructive/10 px-3 py-2">
          <p
            className="min-w-0 flex-1 font-mono whitespace-pre-wrap text-destructive-foreground"
            data-testid="run-error"
          >
            {run.error}
          </p>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t("common.copyError")}
            title={t("common.copyError")}
            onClick={() => void copyError()}
          >
            <CopyIcon />
          </Button>
        </div>
      ) : null}
      {run.dry_run ? (
        <div className="flex flex-col gap-1.5">
          {log.length > 0 ? (
            <>
              <p className="font-medium text-muted-foreground">
                {t("sync.dryRunChanges", { count: log.length })}
              </p>
              <ChangeTree entries={log} />
            </>
          ) : (
            <p className="text-muted-foreground">{t("sync.dryRunNoChanges")}</p>
          )}
          {run.log_truncated ? (
            <p className="text-warning-foreground">
              {t("sync.dryRunTruncated")}
            </p>
          ) : null}
          {log.length > 0 ? (
            <p className="text-muted-foreground">{t("sync.dryRunNote")}</p>
          ) : null}
        </div>
      ) : log.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-muted-foreground">
            {t("sync.runLogTitle", { count: log.length })}
          </p>
          <ul className="flex flex-col gap-1">
            {keyedLog.map(({ entry, key }) => {
              const action = transferActionLabel(entry.what, t)
              return (
                <li
                  key={key}
                  className="rounded-md bg-muted/60 px-2.5 py-1.5 font-mono break-all"
                >
                  <span className="text-foreground">{entry.name}</span>
                  {action ? (
                    <span className="text-muted-foreground"> · {action}</span>
                  ) : null}
                  {entry.error ? (
                    <span className="text-destructive"> — {entry.error}</span>
                  ) : null}
                  {entry.size ? (
                    <span className="text-muted-foreground">
                      {" "}
                      · {formatBytes(entry.size)}
                    </span>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 sm:grid-cols-3">
        <span>
          {t(run.dry_run ? "sync.transferredPlanned" : "sync.transferred")}{" "}
          {formatBytes(stats?.bytes ?? null)}
        </span>
        <span>
          {stats?.transfers ?? 0} {t("sync.transfersCount")}
        </span>
        <span>
          {t(run.dry_run ? "sync.deletesPlanned" : "sync.deletes")}{" "}
          {stats?.deletes ?? 0}
        </span>
        <span>
          {t("sync.checks")} {stats?.checks ?? 0}
        </span>
        <span className={cn((stats?.errors ?? 0) > 0 && "text-destructive")}>
          {t("sync.errorCount", { count: stats?.errors ?? 0 })}
        </span>
        <span>
          {t("sync.speed")} {stats ? `${formatBytes(stats.speed)}/s` : "—"}
        </span>
        <span>
          {t("sync.duration")} {runDuration(run.started_at, run.finished_at)}
        </span>
      </div>
      <p className="flex min-w-0 flex-wrap items-center gap-1 text-muted-foreground">
        <span className="min-w-0 truncate font-mono">
          {locatorLabel(run.source)}
        </span>
        →
        <span className="min-w-0 truncate font-mono">
          {locatorLabel(run.target)}
        </span>
      </p>
      <p className="truncate font-mono text-muted-foreground/70">
        {t("sync.runId")} {run.id}
      </p>
    </div>
  )
}

/** 一条执行记录：状态、触发来源、开始时间、耗时与传输量，点击展开详情。 */
export function RunRow({
  run,
  expanded,
  onToggle,
}: {
  run: SyncRun
  expanded: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation()
  return (
    <Card className="py-0">
      <CardContent className="px-0">
        <button
          type="button"
          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-start transition-colors hover:bg-muted/50"
          onClick={onToggle}
          aria-expanded={expanded}
        >
          <StatusChip status={run.status} />
          {run.dry_run ? (
            <Badge variant="outline" className="font-normal">
              {t("sync.dryRun")}
            </Badge>
          ) : null}
          <Badge variant="outline" className="font-normal">
            {triggerLabel(run.trigger, t)}
          </Badge>
          <Badge variant="secondary" className="font-normal">
            {operationLabel(run, t)}
          </Badge>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {formatTime(run.started_at)}
          </span>
          <span className="text-xs text-muted-foreground">
            {runDuration(run.started_at, run.finished_at)}
          </span>
          {run.stats ? (
            <span className="text-xs whitespace-nowrap text-muted-foreground">
              {formatBytes(run.stats.bytes)}
            </span>
          ) : null}
          {run.log?.length ? (
            <span className="text-xs whitespace-nowrap text-muted-foreground">
              {run.dry_run
                ? t("sync.dryRunChanges", { count: run.log.length })
                : t("sync.runLogTitle", { count: run.log.length })}
            </span>
          ) : null}
          {run.error ? (
            <span
              className="max-w-48 truncate text-xs text-destructive"
              title={run.error}
            >
              {run.error}
            </span>
          ) : null}
          <ChevronDownIcon
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform",
              expanded && "rotate-180"
            )}
            aria-hidden
          />
        </button>
        <Collapse open={expanded}>
          <RunDetail run={run} />
        </Collapse>
      </CardContent>
    </Card>
  )
}
