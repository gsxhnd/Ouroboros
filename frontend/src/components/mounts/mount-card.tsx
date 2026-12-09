import { useTranslation } from "react-i18next"
import {
  CopyIcon,
  PencilIcon,
  PlayIcon,
  SquareIcon,
  TrashIcon,
} from "lucide-react"
import { toast } from "sonner"

import { EndpointPair } from "@/components/common/endpoint-pair"
import { StatusChip } from "@/components/common/status-chip"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { endpointLabel } from "@/lib/sync/labels"
import type { MountSnapshot, MountTask } from "@/lib/types"

const ACTIVE = new Set(["starting", "mounted", "stopping"])

export function mountTitle(mount: MountTask): string {
  const name = mount.name.trim()
  if (name) {
    return name
  }
  return `${endpointLabel(mount.source)} → ${endpointLabel(mount.target)}`
}

export function mountIsActive(status: string): boolean {
  return ACTIVE.has(status)
}

/** 一条挂载：名称、remote → 本地目录、运行状态，以及挂载 / 卸载 / 删除。 */
export function MountCard({
  mount,
  snapshot,
  pending,
  onStart,
  onStop,
  onEdit,
  onDelete,
}: {
  mount: MountTask
  snapshot: MountSnapshot | undefined
  pending: boolean
  onStart: () => void
  onStop: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const status = snapshot?.status ?? "stopped"
  const busy = pending || status === "starting" || status === "stopping"
  const mounted = status === "mounted"
  const active = mountIsActive(status)

  const copyError = async () => {
    const message = snapshot?.error
    if (!message) {
      return
    }
    try {
      await navigator.clipboard.writeText(message)
      toast.success(t("mounts.errorCopied"))
    } catch {
      toast.error(t("errors.requestFailed"))
    }
  }

  const copyPath = async () => {
    const path = mount.target.path
    if (!path) {
      return
    }
    try {
      await navigator.clipboard.writeText(path)
      toast.success(t("mounts.pathCopied"))
    } catch {
      toast.error(t("errors.requestFailed"))
    }
  }

  return (
    <Card className="surface-hover gap-0!">
      <CardContent className="flex flex-col gap-3 pb-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate text-sm font-medium">
            {mountTitle(mount)}
          </span>
          <StatusChip status={status} />
          {mount.vfs_cache_mode ? (
            <Badge variant="outline" className="font-normal">
              {t("mounts.vfsCacheBadge", { mode: mount.vfs_cache_mode })}
            </Badge>
          ) : null}
          {snapshot?.exit_code !== undefined ? (
            <span className="text-xs text-muted-foreground">
              {t("mounts.exitCode", { code: snapshot.exit_code })}
            </span>
          ) : null}
        </div>

        <EndpointPair
          source={endpointLabel(mount.source)}
          target={endpointLabel(mount.target)}
        />

        {snapshot?.error ? (
          <div className="flex items-start gap-2 text-xs text-destructive">
            <p className="min-w-0 flex-1 break-all">{snapshot.error}</p>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={t("mounts.copyError")}
              title={t("mounts.copyError")}
              onClick={() => void copyError()}
            >
              <CopyIcon />
            </Button>
          </div>
        ) : null}
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        {mounted ? (
          <Button size="xs" variant="outline" disabled={busy} onClick={onStop}>
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SquareIcon data-icon="inline-start" />
            )}
            {t("mounts.unmount")}
          </Button>
        ) : (
          <Button size="xs" disabled={busy} onClick={onStart}>
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <PlayIcon data-icon="inline-start" />
            )}
            {t("mounts.start")}
          </Button>
        )}
        <span className="ms-auto flex items-center gap-1">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t("common.edit")}
            title={active ? t("mounts.unmountFirst") : t("common.edit")}
            disabled={active || busy}
            onClick={onEdit}
          >
            <PencilIcon />
          </Button>
          {mount.target.path ? (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={t("mounts.copyPath")}
              title={t("mounts.copyPath")}
              onClick={() => void copyPath()}
            >
              <CopyIcon />
            </Button>
          ) : null}
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t("common.delete")}
            title={active ? t("mounts.unmountFirst") : t("common.delete")}
            disabled={active || busy}
            onClick={onDelete}
          >
            <TrashIcon />
          </Button>
        </span>
      </CardFooter>
    </Card>
  )
}
