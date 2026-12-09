import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { m, useReducedMotion } from "motion/react"
import {
  ChevronRightIcon,
  CopyIcon,
  CornerLeftUpIcon,
  FolderPlusIcon,
  HardDriveIcon,
  MoveIcon,
  RefreshCcwIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"

import {
  BatchTransferDialog,
  MkdirDialog,
  RenameDialog,
  TransferDialog,
  type BatchTransferState,
  type RenameState,
  type TransferState,
} from "@/components/files/dialogs"
import { FileTable, type SortKey } from "@/components/files/file-table"
import { FileTableSkeleton } from "@/components/common/skeletons"
import { WarningNote } from "@/components/common/notes"
import { MOTION_EASE } from "@/components/motion/reveal"
import { PageContainer, PageHeader } from "@/components/common/page-header"
import { ConfirmNameDialog } from "@/components/common/confirm-name-dialog"
import { LocalPathField } from "@/components/common/local-path-field"
import { SelectField } from "@/components/common/select-field"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"
import { withAccessToken } from "@/lib/http/transport"
import { getAuthToken } from "@/lib/auth"
import { call, callQuiet, errorMessage } from "@/lib/http/client"
import { joinPath, parentPath, splitPath } from "@/lib/paths"
import { useStorageStore } from "@/stores/storage-store"
import {
  itemName,
  joinRemote,
  parseTransferTarget,
  remoteParent,
} from "@/lib/files/file-paths"
import type { FilesResponse, ListItem, RemoteInfo } from "@/lib/types"
import { useRcloneStore } from "@/stores/rclone-store"
import { cn } from "cn"

/** 用 XHR 上传单个文件：fetch 拿不到上传进度，且需要可取消。 */
function uploadFileWithProgress(
  file: File,
  params: URLSearchParams,
  signal: AbortSignal,
  onProgress: (loaded: number, total: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", `/api/files/upload?${params}`)
    const token = getAuthToken()
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`)
    }

    const cleanup = () => signal.removeEventListener("abort", abort)
    const fail = (error: Error) => {
      cleanup()
      reject(error)
    }
    const abort = () => xhr.abort()

    signal.addEventListener("abort", abort, { once: true })
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded, event.total)
      }
    }
    xhr.onload = () => {
      cleanup()
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve()
        return
      }
      let payload: unknown = null
      if ((xhr.getResponseHeader("content-type") ?? "").includes("json")) {
        try {
          payload = JSON.parse(xhr.responseText)
        } catch {
          payload = null
        }
      }
      reject(new Error(errorMessage(payload)))
    }
    xhr.onerror = () => fail(new Error(errorMessage(null)))
    xhr.onabort = () => fail(new DOMException("upload cancelled", "AbortError"))

    const form = new FormData()
    form.append("file", file, file.name)
    xhr.send(form)
  })
}

const EMPTY_SELECTION: ReadonlySet<string> = new Set()

export function FilesPage() {
  const { t } = useTranslation()
  const reducedMotion = useReducedMotion()
  const [remotes, setRemotes] = useState<RemoteInfo[]>([])
  const [fsKind, setFsKind] = useState<"remote" | "local">("remote")
  const [remoteName, setRemoteName] = useState("")
  const [remotePath, setRemotePath] = useState("")
  const [localPath, setLocalPath] = useState("")
  const [items, setItems] = useState<ListItem[]>([])
  const [loading, setLoading] = useState(false)
  // 列表拉取失败标记：区别于空目录，内联展示错误和重试，避免误读成「空」。
  const [listFailed, setListFailed] = useState(false)
  const [mkdirOpen, setMkdirOpen] = useState(false)
  const [transfer, setTransfer] = useState<TransferState | null>(null)
  const [batchTransfer, setBatchTransfer] = useState<BatchTransferState | null>(
    null
  )
  const [rename, setRename] = useState<RenameState | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ListItem | null>(null)
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const [selection, setSelection] = useState<{
    key: string
    names: Set<string>
  }>({ key: "", names: new Set() })
  const [sortKey, setSortKey] = useState<SortKey>("name")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [filter, setFilter] = useState("")
  const [uploading, setUploading] = useState(0)
  const [uploadProgress, setUploadProgress] = useState<{
    name: string
    loaded: number
    total: number
  } | null>(null)
  const uploadAbortRef = useRef<AbortController | null>(null)
  const uploadInputRef = useRef<HTMLInputElement>(null)

  // 家目录来自 /api/system/info（随 storage-store 一起加载），收藏的本地
  // 路径就是存储页的本地节点。
  const homeDir = useStorageStore((s) => s.homeDir)
  const storageLoaded = useStorageStore((s) => s.loaded)
  const loadStorage = useStorageStore((s) => s.load)
  const rcloneRunning = useRcloneStore(
    (state) => state.status?.running ?? false
  )

  const currentFs = () => (fsKind === "remote" ? remoteName : localPath.trim())
  const currentRemote = () => (fsKind === "remote" ? remotePath : "")

  const loadRemotes = useCallback(async () => {
    try {
      const data = await call<{ remotes: RemoteInfo[] }>("/api/remotes")
      setRemotes(data.remotes)
      setRemoteName((current) => current || data.remotes[0]?.name || "")
    } catch {
      setRemotes([])
    }
  }, [])

  const list = useCallback(async () => {
    // 端点解析内联在回调里，依赖数组可被静态核对（fsKind / remoteName /
    // remotePath / localPath 全部直接引用）。
    const fs = fsKind === "remote" ? remoteName : localPath.trim()
    const remote = fsKind === "remote" ? remotePath : ""
    if (!fs) {
      setItems([])
      setListFailed(false)
      return
    }
    setLoading(true)
    try {
      const query = new URLSearchParams({ fs, remote })
      const data = await callQuiet<FilesResponse>(`/api/files?${query}`)
      setItems(data.items)
      setListFailed(false)
    } catch {
      // 逐字输入路径会短暂命中不存在的目录，这里不弹 toast；清空并标记
      // 失败，由列表内的重试入口提供反馈，避免刷屏。
      setItems([])
      setListFailed(true)
    } finally {
      setLoading(false)
    }
  }, [fsKind, remoteName, remotePath, localPath])

  useEffect(() => {
    const run = async () => {
      await loadRemotes()
    }
    void run()
  }, [loadRemotes])

  useEffect(() => {
    if (!storageLoaded) {
      void loadStorage()
    }
  }, [storageLoaded, loadStorage])

  useEffect(() => {
    // 本地路径是逐字输入的，防抖后再列目录：无效的中间状态不再连续
    // 请求 rclone，也避免每次按键都把上一份列表清空。
    const timer = window.setTimeout(
      () => void list(),
      fsKind === "local" ? 400 : 0
    )
    return () => window.clearTimeout(timer)
  }, [list, fsKind])

  /** 进入目录：远程模式拼到 remotePath，本地模式替换 localPath。 */
  const enterDir = (name: string) => {
    if (fsKind === "remote") {
      setRemotePath(joinRemote(remotePath, name))
    } else {
      setLocalPath(joinPath(localPath, name))
    }
  }

  /** 排序 + 名称过滤：目录永远排在文件前面。 */
  const visibleItems = useMemo(() => {
    const query = filter.trim().toLowerCase()
    const matched = items.filter((item) => {
      if (!query) {
        return true
      }
      const name = itemName(item).toLowerCase()
      return name.includes(query)
    })
    const direction = sortDir === "asc" ? 1 : -1
    return [...matched].sort((a, b) => {
      const aDir = Boolean(a.is_dir)
      const bDir = Boolean(b.is_dir)
      if (aDir !== bDir) {
        return aDir ? -1 : 1
      }
      const compare = (() => {
        if (sortKey === "size") {
          return (a.size ?? 0) - (b.size ?? 0)
        }
        if (sortKey === "mod_time") {
          return (
            (a.mod_time ? Date.parse(a.mod_time) : 0) -
            (b.mod_time ? Date.parse(b.mod_time) : 0)
          )
        }
        return (a.name ?? a.path ?? "").localeCompare(b.name ?? b.path ?? "")
      })()
      return compare * direction
    })
  }, [items, filter, sortKey, sortDir])

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((current) => (current === "asc" ? "desc" : "asc"))
    } else {
      setSortKey(key)
      setSortDir("asc")
    }
  }

  // 选中集合绑定当前 fs + 路径；切换目录后旧选择自动失效，无需额外 effect。
  const selectionKey = `${fsKind}\u0000${remoteName}\u0000${remotePath}\u0000${localPath}`
  const selectedNames =
    selection.key === selectionKey ? selection.names : EMPTY_SELECTION
  const selectedItems = visibleItems.filter((item) =>
    selectedNames.has(itemName(item))
  )

  const toggleSelected = (name: string, checked: boolean) => {
    setSelection((current) => {
      const names = new Set(
        current.key === selectionKey ? current.names : EMPTY_SELECTION
      )
      if (checked) {
        names.add(name)
      } else {
        names.delete(name)
      }
      return { key: selectionKey, names }
    })
  }

  const toggleAll = (checked: boolean) => {
    setSelection({
      key: selectionKey,
      names: checked
        ? new Set(visibleItems.map((item) => itemName(item)))
        : new Set(),
    })
  }

  const clearSelection = () =>
    setSelection({ key: selectionKey, names: new Set() })

  const hasLocation =
    fsKind === "remote" ? remoteName !== "" : localPath.trim() !== ""
  const actionsDisabled = !rcloneRunning || !hasLocation
  const uploadPercent =
    uploadProgress && uploadProgress.total > 0
      ? Math.round((uploadProgress.loaded / uploadProgress.total) * 100)
      : 0

  const canGoUp =
    fsKind === "remote"
      ? remotePath !== ""
      : parentPath(localPath) !== localPath

  const goUp = () => {
    if (fsKind === "remote") {
      setRemotePath(remoteParent(remotePath))
    } else if (localPath.trim()) {
      setLocalPath(parentPath(localPath))
    }
  }

  // 删除是危险操作：先弹 ConfirmNameDialog 展示名称与影响（目录会连同
  // 内容一并 purge），确认后才发请求，与任务 / 存储的删除确认同一套路。
  const deleteWarning =
    deleteTarget === null
      ? ""
      : deleteTarget.is_dir
        ? t("files.deleteDirConfirm", {
            name: deleteTarget.name ?? deleteTarget.path ?? "",
          })
        : t("files.deleteFileConfirm", {
            name: deleteTarget.name ?? deleteTarget.path ?? "",
          })

  const runDelete = async () => {
    const item = deleteTarget
    setDeleteTarget(null)
    if (!item) {
      return
    }
    const name = itemName(item)
    const params = new URLSearchParams({
      fs: currentFs(),
      remote: joinRemote(currentRemote(), name),
    })
    if (item.is_dir) {
      params.set("purge", "true")
    }
    try {
      await call(`/api/files?${params}`, { method: "DELETE" })
      toast.success(t("files.deleted", { name }))
      await list()
    } catch {
      // call() has already shown the error toast.
    }
  }

  const mkdir = async (name: string) => {
    await call("/api/files/mkdir", {
      method: "POST",
      body: {
        fs: currentFs(),
        remote: joinRemote(currentRemote(), name),
      },
    })
    toast.success(t("files.created", { name }))
    await list()
  }

  const deleteSelected = async () => {
    setBatchDeleteOpen(false)
    const items = selectedItems.slice()
    if (items.length === 0) {
      return
    }
    let failed = 0
    for (const item of items) {
      const name = itemName(item)
      const params = new URLSearchParams({
        fs: currentFs(),
        remote: joinRemote(currentRemote(), name),
      })
      if (item.is_dir) {
        params.set("purge", "true")
      }
      try {
        await call(`/api/files?${params}`, { method: "DELETE" })
      } catch {
        failed += 1
      }
    }
    if (failed === 0) {
      toast.success(t("files.batchDeleteDone", { count: items.length }))
    }
    clearSelection()
    await list()
  }

  const submitBatchTransfer = async () => {
    const state = batchTransfer
    if (!state) {
      return
    }
    const target = state.target.trim()
    if (!target) {
      toast.error(t("files.targetRequired"))
      return
    }
    let failed = 0
    for (const item of state.items) {
      const name = itemName(item)
      const destination = parseTransferTarget(target, {
        name,
        isDir: Boolean(item.is_dir),
      })
      try {
        await call(`/api/files/${state.kind}`, {
          method: "POST",
          body: {
            src_fs: currentFs(),
            src_remote: joinRemote(currentRemote(), name) || undefined,
            dst_fs: destination.fs,
            dst_remote: destination.remote,
            directory: Boolean(item.is_dir),
          },
        })
      } catch {
        failed += 1
      }
    }
    setBatchTransfer(null)
    clearSelection()
    if (failed === 0) {
      toast.success(
        t("files.batchTransferSubmitted", { count: state.items.length })
      )
    }
    await list()
  }

  const submitTransfer = async () => {
    if (!transfer) {
      return
    }
    const name = itemName(transfer.item)
    const target = transfer.target.trim()
    if (!target) {
      toast.error(t("files.targetRequired"))
      return
    }
    const destination = parseTransferTarget(target, {
      name,
      isDir: Boolean(transfer.item.is_dir),
    })
    await call(`/api/files/${transfer.kind}`, {
      method: "POST",
      body: {
        src_fs: currentFs(),
        src_remote: joinRemote(currentRemote(), name) || undefined,
        dst_fs: destination.fs,
        dst_remote: destination.remote,
        directory: Boolean(transfer.item.is_dir),
      },
    })
    toast.success(
      t("files.submitted", {
        kind: transfer.kind === "copy" ? t("common.copy") : t("common.move"),
        name,
        target,
      })
    )
    setTransfer(null)
    await list()
  }

  /** 重命名：把文件/目录移动到同目录下的新名字。 */
  const submitRename = async () => {
    if (!rename) {
      return
    }
    const name = itemName(rename.item)
    const target = rename.name.trim()
    if (!target || target.includes("/")) {
      toast.error(t("files.renameInvalid"))
      return
    }
    await call("/api/files/move", {
      method: "POST",
      body: {
        src_fs: currentFs(),
        src_remote: joinRemote(currentRemote(), name),
        dst_fs: currentFs(),
        dst_remote: joinRemote(currentRemote(), target),
        directory: Boolean(rename.item.is_dir),
      },
    })
    toast.success(t("files.renameDone", { name, target }))
    setRename(null)
    await list()
  }

  /** 上传选中的文件（可多选）：逐个发给后端，显示进度并支持中止。 */
  const uploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) {
      return
    }
    const fs = currentFs()
    const remote = currentRemote()
    if (!fs) {
      toast.error(t("files.uploadNoLocation"))
      return
    }
    const controller = new AbortController()
    uploadAbortRef.current = controller
    setUploading(files.length)
    let completed = 0
    let failed = 0
    let cancelled = false
    try {
      for (const file of Array.from(files)) {
        if (controller.signal.aborted) {
          cancelled = true
          break
        }
        setUploadProgress({ name: file.name, loaded: 0, total: file.size })
        const params = new URLSearchParams({ fs, remote, name: file.name })
        try {
          await uploadFileWithProgress(
            file,
            params,
            controller.signal,
            (loaded, total) =>
              setUploadProgress({ name: file.name, loaded, total })
          )
          completed += 1
        } catch (error) {
          if (
            controller.signal.aborted ||
            (error instanceof DOMException && error.name === "AbortError")
          ) {
            cancelled = true
            break
          }
          const reason =
            error instanceof Error ? error.message : errorMessage(null)
          toast.error(
            `${t("files.uploadFailed", { name: file.name })}: ${reason}`
          )
          failed += 1
        }
      }
      if (cancelled) {
        toast(t("files.uploadCancelled", { count: completed }))
      } else if (failed === 0) {
        toast.success(t("files.uploaded", { count: files.length }))
      }
    } finally {
      uploadAbortRef.current = null
      setUploading(0)
      setUploadProgress(null)
      if (uploadInputRef.current) {
        uploadInputRef.current.value = ""
      }
      await list()
    }
  }

  /** 下载单个文件：先探测接口，失败时提示后端给出的原因。 */ const downloadItem =
    async (item: ListItem) => {
      const name = itemName(item)
      const params = new URLSearchParams({
        fs: currentFs(),
        remote: joinRemote(currentRemote(), name),
      })
      const url = `/api/files/download?${params}`
      const token = getAuthToken()
      try {
        const response = await fetch(url, {
          credentials: "same-origin",
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        })
        if (!response.ok) {
          let payload: unknown = null
          if ((response.headers.get("content-type") ?? "").includes("json")) {
            payload = await response.json().catch(() => null)
          }
          toast.error(errorMessage(payload))
          return
        }
        // 取消刚才用于校验的请求体，真正的下载交给浏览器流式完成。
        await response.body?.cancel().catch(() => undefined)
        const link = document.createElement("a")
        link.href = withAccessToken(url)
        link.download = name
        document.body.appendChild(link)
        link.click()
        link.remove()
      } catch {
        toast.error(errorMessage(null))
      }
    }

  const crumbs = remotePath ? remotePath.split("/") : []
  const localCrumbs =
    fsKind === "local" && localPath.trim() ? splitPath(localPath) : []

  return (
    <PageContainer>
      <PageHeader title={t("nav.files")} description={t("nav.filesHint")} />

      {!rcloneRunning ? (
        <WarningNote>{t("files.rcloneOffline")}</WarningNote>
      ) : null}

      <Card className="overflow-visible py-0">
        <CardContent className="flex flex-col gap-3 p-4">
          <p className="text-xs text-muted-foreground">
            {t("files.locationDescription")}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              label={t("files.source")}
              className="w-full sm:w-52"
              value={fsKind}
              options={[
                { value: "remote", label: t("files.sourceRemote") },
                { value: "local", label: t("files.sourceLocal") },
              ]}
              onChange={(next) => {
                setFsKind(next)
                // 切到本地模式时空路径默认填家目录；家目录未知时退回 ~（后端会展开）。
                if (next === "local") {
                  setLocalPath((current) => current.trim() || homeDir || "~")
                }
              }}
            />
            {fsKind === "remote" ? (
              <SelectField
                label={t("files.remoteLabel")}
                className="w-full sm:w-56"
                value={remoteName}
                options={remotes.map((r) => ({ value: r.name, label: r.name }))}
                onChange={(next) => {
                  setRemoteName(next)
                  setRemotePath("")
                }}
                disabled={remotes.length === 0}
                placeholder={
                  remotes.length === 0 ? t("files.noRemotes") : undefined
                }
              />
            ) : (
              <div className="flex w-full flex-col gap-1.5 sm:w-72">
                <Label htmlFor="files-local-dir">{t("files.localDir")}</Label>
                <LocalPathField
                  id="files-local-dir"
                  className="font-mono"
                  aria-label={t("files.localDir")}
                  placeholder="/absolute/path"
                  value={localPath}
                  onChange={setLocalPath}
                  suggest
                />
              </div>
            )}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={actionsDisabled}
                onClick={() => void list()}
              >
                <RefreshCcwIcon data-icon="inline-start" />
                {t("common.refresh")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={actionsDisabled}
                onClick={() => setMkdirOpen(true)}
              >
                <FolderPlusIcon data-icon="inline-start" />
                {t("files.newDir")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={uploading > 0 || actionsDisabled}
                onClick={() => uploadInputRef.current?.click()}
              >
                <UploadIcon data-icon="inline-start" />
                {uploading > 0
                  ? t("files.uploading", { count: uploading })
                  : t("files.upload")}
              </Button>
              <input
                ref={uploadInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(event) => void uploadFiles(event.target.files)}
                aria-label={t("files.upload")}
              />
            </div>
            {uploading > 0 && uploadProgress ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="max-w-64 truncate" title={uploadProgress.name}>
                  {t("files.uploadProgress", {
                    name: uploadProgress.name,
                    percent: uploadPercent,
                  })}
                </span>
                <Progress value={uploadPercent} className="w-40" />
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => uploadAbortRef.current?.abort()}
                >
                  <XIcon data-icon="inline-start" />
                  {t("files.cancelUpload")}
                </Button>
              </div>
            ) : null}
          </div>
        </CardContent>
        <Separator />
        <div className="flex min-w-0 flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("files.up")}
            disabled={!canGoUp}
            onClick={goUp}
          >
            <CornerLeftUpIcon />
          </Button>
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-sm text-muted-foreground">
            {fsKind === "remote" ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(
                    crumbs.length === 0 && "font-medium text-foreground"
                  )}
                  onClick={() => setRemotePath("")}
                >
                  <HardDriveIcon data-icon="inline-start" />
                  {t("files.root")}
                </Button>
                {crumbs.map((crumb, index) => (
                  <m.span
                    key={crumbs.slice(0, index + 1).join("/")}
                    initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.18, ease: MOTION_EASE }}
                    className="flex shrink-0 items-center gap-1"
                  >
                    <ChevronRightIcon className="size-3.5 shrink-0" />
                    <Button
                      variant="ghost"
                      size="sm"
                      className={cn(
                        index === crumbs.length - 1 &&
                          "font-medium text-foreground"
                      )}
                      onClick={() =>
                        setRemotePath(crumbs.slice(0, index + 1).join("/"))
                      }
                    >
                      {crumb}
                    </Button>
                  </m.span>
                ))}
              </>
            ) : (
              localCrumbs.map((crumb, index) => (
                <m.span
                  key={crumb.path}
                  initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.18, ease: MOTION_EASE }}
                  className="flex shrink-0 items-center gap-1"
                >
                  {index > 0 ? (
                    <ChevronRightIcon className="size-3.5 shrink-0" />
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn(
                      index === localCrumbs.length - 1 &&
                        "font-medium text-foreground"
                    )}
                    onClick={() => setLocalPath(crumb.path)}
                  >
                    {crumb.name}
                  </Button>
                </m.span>
              ))
            )}
          </div>
          <InputGroup className="w-full shrink-0 sm:w-56">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              placeholder={t("files.filterPlaceholder")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label={t("files.filterPlaceholder")}
            />
          </InputGroup>
        </div>
        <Separator />
        {selectedItems.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2 text-xs">
            <span className="font-medium">
              {t("files.selected", { count: selectedItems.length })}
            </span>
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                setBatchTransfer({
                  kind: "copy",
                  items: selectedItems,
                  target: fsKind === "remote" ? remoteName : "",
                })
              }
            >
              <CopyIcon data-icon="inline-start" />
              {t("common.copy")}
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                setBatchTransfer({
                  kind: "move",
                  items: selectedItems,
                  target: fsKind === "remote" ? "" : remotePath,
                })
              }
            >
              <MoveIcon data-icon="inline-start" />
              {t("common.move")}
            </Button>
            <Button
              size="xs"
              variant="destructive"
              onClick={() => setBatchDeleteOpen(true)}
            >
              <TrashIcon data-icon="inline-start" />
              {t("common.delete")}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className="ms-auto"
              onClick={clearSelection}
            >
              <XIcon data-icon="inline-start" />
              {t("files.clearSelection")}
            </Button>
          </div>
        ) : null}
        {/* 目录切换时整块淡入；排序、过滤不换 key，保持即时反馈。 */}
        <m.div
          key={
            fsKind === "remote"
              ? `${remoteName}:${remotePath}`
              : `local:${localPath}`
          }
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: MOTION_EASE }}
        >
          {loading && items.length === 0 ? (
            <FileTableSkeleton label={t("files.loading")} />
          ) : listFailed ? (
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-16 text-center">
              <p className="text-sm text-pretty text-muted-foreground">
                {t("files.loadFailed")}
              </p>
              <Button size="sm" variant="outline" onClick={() => void list()}>
                <RefreshCcwIcon data-icon="inline-start" />
                {t("common.retry")}
              </Button>
            </div>
          ) : visibleItems.length === 0 ? (
            <p className="px-4 py-16 text-center text-sm text-pretty text-muted-foreground">
              {!hasLocation
                ? t("files.selectLocation")
                : !rcloneRunning
                  ? t("files.offlineList")
                  : items.length === 0
                    ? t("files.empty")
                    : t("files.noMatches")}
            </p>
          ) : (
            <FileTable
              items={visibleItems}
              sortKey={sortKey}
              sortDir={sortDir}
              onToggleSort={toggleSort}
              onEnterDir={enterDir}
              onDownload={(item) => void downloadItem(item)}
              onRename={(item) => setRename({ item, name: itemName(item) })}
              onCopy={(item) =>
                setTransfer({
                  kind: "copy",
                  item,
                  target: fsKind === "remote" ? remoteName : "",
                })
              }
              onMove={(item) =>
                setTransfer({
                  kind: "move",
                  item,
                  target: fsKind === "remote" ? "" : remotePath,
                })
              }
              onDelete={(item) => setDeleteTarget(item)}
              selection={selectedNames}
              onToggleSelected={toggleSelected}
              onToggleAll={toggleAll}
            />
          )}
        </m.div>
      </Card>

      <MkdirDialog
        open={mkdirOpen}
        onOpenChange={setMkdirOpen}
        onCreate={mkdir}
      />

      <TransferDialog
        state={transfer}
        onTargetChange={(target) =>
          setTransfer((current) => (current ? { ...current, target } : current))
        }
        onClose={() => setTransfer(null)}
        onSubmit={() => void submitTransfer()}
      />

      <BatchTransferDialog
        state={batchTransfer}
        onTargetChange={(target) =>
          setBatchTransfer((current) =>
            current ? { ...current, target } : current
          )
        }
        onClose={() => setBatchTransfer(null)}
        onSubmit={() => void submitBatchTransfer()}
      />

      <RenameDialog
        state={rename}
        onNameChange={(name) =>
          setRename((current) => (current ? { ...current, name } : current))
        }
        onClose={() => setRename(null)}
        onSubmit={() => void submitRename()}
      />

      <ConfirmNameDialog
        open={deleteTarget !== null}
        title={t("common.delete")}
        warning={deleteWarning}
        expectedName={null}
        confirmLabel={t("common.delete")}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null)
          }
        }}
        onConfirm={() => void runDelete()}
      />

      <ConfirmNameDialog
        open={batchDeleteOpen}
        title={t("files.batchDeleteTitle")}
        warning={t("files.batchDeleteConfirm", {
          count: selectedItems.length,
        })}
        expectedName={null}
        confirmLabel={t("common.delete")}
        onOpenChange={setBatchDeleteOpen}
        onConfirm={() => void deleteSelected()}
      />
    </PageContainer>
  )
}
