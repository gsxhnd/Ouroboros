import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  ArrowRightIcon,
  CloudIcon,
  FolderOpenIcon,
  RefreshCwIcon,
} from "lucide-react"
import { toast } from "sonner"

import { LocalPathField } from "@/components/common/local-path-field"
import { WarningNote } from "@/components/common/notes"
import { SelectField } from "@/components/common/select-field"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  localStorageOptions,
  remoteOptions,
  validateMountForm,
  withCustomLocalOption,
} from "@/lib/mounts/mount-form-model"
import { isLocalPath } from "@/lib/paths"
import type { MountTask, RemoteInfo } from "@/lib/types"
import { useMountStore } from "@/stores/mount-store"
import { useStorageStore } from "@/stores/storage-store"

/**
 * 新建挂载：源固定是 remote（可带子路径），目标固定是本地目录。
 * 两端都给可选项：remote 来自已配置列表，本地来自存储页收藏；
 * 列表为空时仍允许手动输入，避免 rclone 离线时完全无法保存。
 */
export function MountDialog({
  open,
  onOpenChange,
  remotes,
  mount = null,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  remotes: RemoteInfo[]
  mount?: MountTask | null
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[min(94vw,48rem)] flex-col gap-0 overflow-y-auto p-0 sm:max-w-none">
        <MountForm
          key={open ? (mount?.id ?? "new") : "closed"}
          mount={mount}
          remotes={remotes}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function MountForm({
  mount,
  remotes,
  onClose,
}: {
  mount: MountTask | null
  remotes: RemoteInfo[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const createMount = useMountStore((state) => state.createMount)
  const updateMount = useMountStore((state) => state.updateMount)
  const editing = mount !== null
  const nodes = useStorageStore((state) => state.nodes)
  const homeDir = useStorageStore((state) => state.homeDir)
  const storageLoaded = useStorageStore((state) => state.loaded)
  const loadStorage = useStorageStore((state) => state.load)

  const [name, setName] = useState(mount?.name ?? "")
  const [remote, setRemote] = useState(mount?.source.remote ?? "")
  const [remoteTouched, setRemoteTouched] = useState(
    Boolean(mount?.source.remote)
  )
  const [remotePath, setRemotePath] = useState(mount?.source.path ?? "")
  const [localPath, setLocalPath] = useState(mount?.target.path ?? "")
  const [vfsCacheMode, setVfsCacheMode] = useState(mount?.vfs_cache_mode ?? "")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!storageLoaded) {
      void loadStorage()
    }
  }, [storageLoaded, loadStorage])

  // remote 列表可能比弹窗更晚返回：未手动选过时跟随第一项，选过就尊重用户。
  const effectiveRemote =
    !remoteTouched && !remote && remotes.length > 0 ? remotes[0].name : remote
  const chooseRemote = (value: string) => {
    setRemoteTouched(true)
    setRemote(value)
  }

  const errors = useMemo(
    () =>
      validateMountForm({
        name,
        remote: effectiveRemote,
        remotePath,
        localPath,
      }),
    [name, effectiveRemote, remotePath, localPath]
  )
  const valid = Object.keys(errors).length === 0

  // 校验错误只在该字段被改过之后才显示：弹窗刚打开时表单为空，不该满屏报错。
  const [touched, setTouched] = useState<
    Partial<Record<"name" | "remotePath" | "localPath", boolean>>
  >({})
  const touch = (key: "name" | "remotePath" | "localPath") =>
    setTouched((current) =>
      current[key] ? current : { ...current, [key]: true }
    )
  const shown = (key: "name" | "remotePath" | "localPath") =>
    touched[key] ? errors[key] : undefined
  // remote 的门控复用 remoteTouched：跟随第一个 remote 的自动填充不算用户操作。
  const remoteError = remoteTouched ? errors.remote : undefined

  const remoteChoices = useMemo(() => remoteOptions(remotes), [remotes])
  const favorites = useMemo(
    () => localStorageOptions(nodes, homeDir),
    [nodes, homeDir]
  )
  const localChoices = useMemo(
    () => withCustomLocalOption(favorites, localPath),
    [favorites, localPath]
  )
  const localSelectValue = isLocalPath(localPath.trim()) ? localPath.trim() : ""

  const fieldError = (key?: string) =>
    key ? (
      <p className="text-xs text-destructive" role="alert">
        {t(`mounts.${key}`)}
      </p>
    ) : null

  const submit = async () => {
    if (!valid || submitting) {
      return
    }
    setSubmitting(true)
    try {
      const input = {
        name: name.trim(),
        source: {
          kind: "remote" as const,
          remote: effectiveRemote.trim(),
          path: remotePath.trim(),
        },
        target: { kind: "local" as const, path: localPath.trim() },
        vfs_cache_mode: vfsCacheMode,
      }
      const result = mount
        ? await updateMount(mount.id, input)
        : await createMount(input)
      if (result) {
        toast.success(
          t(editing ? "mounts.updated" : "mounts.created", {
            name: result.name,
          })
        )
        onClose()
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader className="border-b px-4 py-3">
        <DialogTitle>
          {t(editing ? "mounts.editTitle" : "mounts.createTitle")}
        </DialogTitle>
        <p className="text-xs text-muted-foreground">
          {t(editing ? "mounts.editDescription" : "mounts.createDescription")}
        </p>
      </DialogHeader>

      <div className="flex flex-col gap-4 px-4 py-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="mount-name">{t("mounts.name")}</Label>
          <Input
            id="mount-name"
            value={name}
            maxLength={100}
            placeholder={t("mounts.namePlaceholder")}
            aria-invalid={Boolean(shown("name"))}
            onChange={(event) => {
              touch("name")
              setName(event.target.value)
            }}
          />
          {fieldError(shown("name"))}
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-start">
          <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-muted/20 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <CloudIcon className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{t("mounts.source")}</p>
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    {t("mounts.remoteHint")}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t("mounts.refreshRemotes")}
                title={t("mounts.refreshRemotes")}
                onClick={() => void loadStorage()}
              >
                <RefreshCwIcon />
              </Button>
            </div>

            {remoteChoices.length > 0 ? (
              <SelectField
                label={t("mounts.remoteName")}
                value={effectiveRemote}
                options={remoteChoices}
                placeholder={t("sync.remoteSelect")}
                invalid={Boolean(remoteError)}
                onChange={chooseRemote}
              />
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mount-remote">{t("mounts.remoteName")}</Label>
                <Input
                  id="mount-remote"
                  value={effectiveRemote}
                  placeholder={t("mounts.remoteNamePlaceholder")}
                  aria-invalid={Boolean(remoteError)}
                  onChange={(event) => chooseRemote(event.target.value)}
                />
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {t("mounts.remoteEmptyHint")}
                </p>
              </div>
            )}
            {fieldError(remoteError)}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mount-remote-path">
                {t("mounts.remotePath")}
              </Label>
              <Input
                id="mount-remote-path"
                className="font-mono"
                value={remotePath}
                placeholder={t("sync.remotePathPlaceholder")}
                aria-invalid={Boolean(shown("remotePath"))}
                onChange={(event) => {
                  touch("remotePath")
                  setRemotePath(event.target.value)
                }}
              />
              {shown("remotePath") ? (
                fieldError(shown("remotePath"))
              ) : (
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {t("mounts.remotePathHint")}
                </p>
              )}
            </div>
          </section>

          <div className="hidden justify-center pt-8 sm:flex">
            <ArrowRightIcon className="size-4 text-muted-foreground" />
          </div>

          <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-muted/20 p-3">
            <div className="flex min-w-0 items-start gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <FolderOpenIcon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{t("mounts.target")}</p>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {t("mounts.localHint")}
                </p>
              </div>
            </div>

            <SelectField
              label={t("mounts.localSelect")}
              value={localSelectValue}
              options={localChoices.map((option) => ({
                value: option.value,
                label:
                  option.source === "home"
                    ? `${t("common.homeDirectory")} · ${option.path}`
                    : option.source === "custom"
                      ? `${t("mounts.customPath")} · ${option.path}`
                      : `${option.name} · ${option.path}`,
              }))}
              placeholder={
                localChoices.length > 0
                  ? t("mounts.localSelectPlaceholder")
                  : t("mounts.localSelectEmpty")
              }
              disabled={localChoices.length === 0}
              invalid={Boolean(shown("localPath"))}
              onChange={(value) => {
                touch("localPath")
                setLocalPath(value)
              }}
            />

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mount-target">{t("mounts.localPath")}</Label>
              <LocalPathField
                id="mount-target"
                ariaLabel={t("mounts.target")}
                className="font-mono"
                invalid={Boolean(shown("localPath"))}
                value={localPath}
                placeholder={t("sync.localPathPlaceholder")}
                onChange={(value) => {
                  touch("localPath")
                  setLocalPath(value)
                }}
              />
              {shown("localPath") ? (
                fieldError(shown("localPath"))
              ) : (
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {t("mounts.localPathHint")}
                </p>
              )}
            </div>
          </section>
        </div>

        <div className="flex flex-col gap-1.5">
          <SelectField
            label={t("mounts.vfsCacheMode")}
            value={vfsCacheMode}
            onChange={setVfsCacheMode}
            options={[
              { value: "", label: t("mounts.vfsCacheDefault") },
              { value: "off", label: t("mounts.vfsCacheOff") },
              { value: "minimal", label: t("mounts.vfsCacheMinimal") },
              { value: "writes", label: t("mounts.vfsCacheWrites") },
              { value: "full", label: t("mounts.vfsCacheFull") },
            ]}
          />
          <p className="text-[11px] leading-snug text-muted-foreground">
            {t("mounts.vfsCacheHint")}
          </p>
        </div>

        <WarningNote>{t("mounts.impact")}</WarningNote>
      </div>

      <DialogFooter className="mx-0 mb-0 rounded-none px-4 py-3">
        <DialogClose render={<Button variant="outline" />}>
          {t("common.cancel")}
        </DialogClose>
        <Button disabled={!valid || submitting} onClick={() => void submit()}>
          {t(editing ? "common.save" : "common.create")}
        </Button>
      </DialogFooter>
    </>
  )
}
