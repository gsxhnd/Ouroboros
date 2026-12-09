import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { HardDriveIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { ConfirmNameDialog } from "@/components/common/confirm-name-dialog"
import { EmptyHint, ErrorNote, WarningNote } from "@/components/common/notes"
import { CardListSkeleton } from "@/components/common/skeletons"
import { PageContainer, PageHeader } from "@/components/common/page-header"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { EndpointSummary } from "@/components/common/endpoint-pair"
import { Stagger } from "@/components/motion/reveal"
import { MountCard, mountTitle } from "@/components/mounts/mount-card"
import { MountDialog } from "@/components/mounts/mount-dialog"
import { subscribeMounts, useMountStore } from "@/stores/mount-store"
import { endpointLabel } from "@/lib/sync/labels"
import type { MountTask } from "@/lib/types"
import { useRcloneStore } from "@/stores/rclone-store"
import { useStorageStore } from "@/stores/storage-store"

export function MountsPage() {
  const { t } = useTranslation()
  const mounts = useMountStore((state) => state.mounts)
  const snapshots = useMountStore((state) => state.snapshots)
  const loaded = useMountStore((state) => state.loaded)
  const error = useMountStore((state) => state.error)
  const load = useMountStore((state) => state.load)
  const deleteMount = useMountStore((state) => state.deleteMount)
  const startMount = useMountStore((state) => state.startMount)
  const stopMount = useMountStore((state) => state.stopMount)
  const rcloneRunning = useRcloneStore(
    (state) => state.status?.running ?? false
  )
  // 与存储页共用同一份 remote 列表，避免弹窗里出现一份过期数据。
  const remotes = useStorageStore((state) => state.remotes)
  const storageLoaded = useStorageStore((state) => state.loaded)
  const loadStorage = useStorageStore((state) => state.load)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingMount, setEditingMount] = useState<MountTask | null>(null)
  const [startConfirm, setStartConfirm] = useState<MountTask | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState<MountTask | null>(null)
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set())

  useEffect(() => {
    void load()
    if (!storageLoaded) {
      void loadStorage()
    }
    return subscribeMounts()
  }, [load, storageLoaded, loadStorage])

  const markPending = (id: string, active: boolean) => {
    setPending((current) => {
      const next = new Set(current)
      if (active) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })
  }

  const confirmStart = async (mount: MountTask) => {
    setStartConfirm(null)
    markPending(mount.id, true)
    try {
      const snapshot = await startMount(mount.id)
      if (snapshot.status === "failed") {
        toast.error(snapshot.error || t("mounts.failed"))
        return
      }
      toast.success(t("mounts.started", { name: mountTitle(mount) }))
    } catch {
      // call() 已经弹出错误提示。
    } finally {
      markPending(mount.id, false)
    }
  }

  const stop = async (mount: MountTask) => {
    markPending(mount.id, true)
    try {
      await stopMount(mount.id)
      toast.success(t("mounts.unmounted", { name: mountTitle(mount) }))
    } catch {
      // call() 已经弹出错误提示。
    } finally {
      markPending(mount.id, false)
    }
  }

  const confirmDelete = async (mount: MountTask) => {
    setDeleteConfirm(null)
    try {
      await deleteMount(mount.id)
    } catch {
      return
    }
    toast.success(t("mounts.deleteDone", { name: mountTitle(mount) }))
  }

  const deleteLabel = deleteConfirm ? mountTitle(deleteConfirm) : ""

  return (
    <PageContainer>
      <PageHeader
        title={t("nav.mounts")}
        description={t("nav.mountsHint")}
        actions={
          <Button
            onClick={() => {
              setEditingMount(null)
              setDialogOpen(true)
            }}
          >
            <PlusIcon data-icon="inline-start" />
            {t("mounts.new")}
          </Button>
        }
      />

      {!rcloneRunning ? (
        <WarningNote>{t("mounts.rcloneOffline")}</WarningNote>
      ) : null}
      {error ? (
        <ErrorNote onRetry={() => void load()}>{error}</ErrorNote>
      ) : null}

      {!loaded ? (
        <CardListSkeleton label={t("mounts.loading")} />
      ) : mounts.length === 0 ? (
        <EmptyHint
          icon={<HardDriveIcon />}
          action={
            <Button
              variant="outline"
              onClick={() => {
                setEditingMount(null)
                setDialogOpen(true)
              }}
            >
              <PlusIcon data-icon="inline-start" />
              {t("mounts.new")}
            </Button>
          }
        >
          {t("mounts.empty")}
        </EmptyHint>
      ) : (
        <Stagger>
          {mounts.map((mount) => (
            <MountCard
              key={mount.id}
              mount={mount}
              snapshot={snapshots.find((item) => item.edge_id === mount.id)}
              pending={pending.has(mount.id)}
              onStart={() => setStartConfirm(mount)}
              onStop={() => void stop(mount)}
              onEdit={() => {
                setEditingMount(mount)
                setDialogOpen(true)
              }}
              onDelete={() => setDeleteConfirm(mount)}
            />
          ))}
        </Stagger>
      )}

      <MountDialog
        open={dialogOpen}
        mount={editingMount}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) {
            setEditingMount(null)
          }
        }}
        remotes={remotes}
      />

      <MountStartDialog
        mount={startConfirm}
        onClose={() => setStartConfirm(null)}
        onConfirm={() => {
          if (startConfirm) {
            void confirmStart(startConfirm)
          }
        }}
      />

      <ConfirmNameDialog
        open={deleteConfirm !== null}
        title={t("mounts.deleteTitle")}
        warning={t("mounts.deleteWarning", { name: deleteLabel })}
        expectedName={deleteConfirm ? deleteLabel : null}
        confirmLabel={t("common.delete")}
        onOpenChange={(open) => !open && setDeleteConfirm(null)}
        onConfirm={() => {
          if (deleteConfirm) {
            void confirmDelete(deleteConfirm)
          }
        }}
      />
    </PageContainer>
  )
}

/** 挂载前确认：展示源、目标和「改动会写回远程」的影响。 */
function MountStartDialog({
  mount,
  onClose,
  onConfirm,
}: {
  mount: MountTask | null
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog open={mount !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(92vw,30rem)] sm:max-w-none">
        <DialogHeader>
          <DialogTitle>{t("mounts.startTitle")}</DialogTitle>
        </DialogHeader>
        {mount ? (
          <div className="flex flex-col gap-3 text-sm">
            <EndpointSummary
              sourceLabel={t("mounts.source")}
              source={endpointLabel(mount.source)}
              targetLabel={t("mounts.target")}
              target={endpointLabel(mount.target)}
            />
            <WarningNote>{t("mounts.impact")}</WarningNote>
          </div>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            {t("common.cancel")}
          </DialogClose>
          <Button variant="destructive" onClick={onConfirm}>
            {t("mounts.start")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
