import { useEffect, useMemo } from "react"
import { useTranslation } from "react-i18next"
import {
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  FolderIcon,
  MoveIcon,
  PenLineIcon,
  TrashIcon,
} from "lucide-react"

import { FileListHeader } from "@/components/files/file-table"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Spinner } from "@/components/ui/spinner"
import { itemName } from "@/lib/files/file-paths"
import {
  buildFileTreeRows,
  type FileTreeRow,
  type TreeNodeData,
} from "@/lib/files/file-tree"
import type { SortKey } from "@/lib/files/item-order"
import type { ListItem } from "@/lib/types"
import { formatBytes } from "@/lib/format"
import { cn } from "cn"

/**
 * 文件树：与列表同列（名称 / 大小 / 修改时间 / 操作），目录行多一个
 * 展开箭头，子目录按需懒加载。点目录名进入该目录（树根随面包屑移动），
 * 点箭头就地展开；行的 path 是相对当前目录的路径，操作回调直接透传。
 */
export function FileTree({
  items,
  filter,
  sortKey,
  sortDir,
  onToggleSort,
  nodeData,
  isExpanded,
  ensureLoaded,
  retryNode,
  onToggleExpanded,
  onEnterDir,
  onDownload,
  onRename,
  onCopy,
  onMove,
  onDelete,
  selection,
  onToggleSelected,
}: {
  items: ListItem[]
  filter: string
  sortKey: SortKey
  sortDir: "asc" | "desc"
  onToggleSort: (key: SortKey) => void
  nodeData: (relPath: string) => TreeNodeData | undefined
  isExpanded: (relPath: string) => boolean
  ensureLoaded: (relPath: string) => void
  retryNode: (relPath: string) => void
  onToggleExpanded: (relPath: string) => void
  onEnterDir: (relPath: string) => void
  onDownload: (item: ListItem) => void
  onRename: (item: ListItem) => void
  onCopy: (item: ListItem) => void
  onMove: (item: ListItem) => void
  onDelete: (item: ListItem) => void
  selection: ReadonlySet<string>
  onToggleSelected: (path: string, checked: boolean) => void
}) {
  const rows = useMemo(
    () =>
      buildFileTreeRows({
        rootItems: items,
        filter,
        sortKey,
        sortDir,
        isExpanded,
        nodeData,
      }),
    [items, filter, sortKey, sortDir, isExpanded, nodeData]
  )

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] table-fixed text-sm">
        <FileListHeader
          sortKey={sortKey}
          sortDir={sortDir}
          onToggleSort={onToggleSort}
        />
        <tbody>
          {rows.map((row) =>
            row.kind === "item" ? (
              <TreeRow
                key={row.relPath}
                row={row}
                nodeData={nodeData}
                isExpanded={isExpanded}
                ensureLoaded={ensureLoaded}
                onToggleExpanded={onToggleExpanded}
                onEnterDir={onEnterDir}
                onDownload={onDownload}
                onRename={onRename}
                onCopy={onCopy}
                onMove={onMove}
                onDelete={onDelete}
                selection={selection}
                onToggleSelected={onToggleSelected}
              />
            ) : (
              <TreeStatusRow
                key={`status:${row.relPath}`}
                row={row}
                retryNode={retryNode}
              />
            )
          )}
        </tbody>
      </table>
    </div>
  )
}

/** 单行条目：展开中的目录在挂载期间保证子目录已请求。 */
function TreeRow({
  row,
  nodeData,
  isExpanded,
  ensureLoaded,
  onToggleExpanded,
  onEnterDir,
  onDownload,
  onRename,
  onCopy,
  onMove,
  onDelete,
  selection,
  onToggleSelected,
}: {
  row: Extract<FileTreeRow, { kind: "item" }>
  nodeData: (relPath: string) => TreeNodeData | undefined
  isExpanded: (relPath: string) => boolean
  ensureLoaded: (relPath: string) => void
  onToggleExpanded: (relPath: string) => void
  onEnterDir: (relPath: string) => void
  onDownload: (item: ListItem) => void
  onRename: (item: ListItem) => void
  onCopy: (item: ListItem) => void
  onMove: (item: ListItem) => void
  onDelete: (item: ListItem) => void
  selection: ReadonlySet<string>
  onToggleSelected: (path: string, checked: boolean) => void
}) {
  const { t } = useTranslation()
  const { item, relPath, depth } = row
  const isDir = Boolean(item.is_dir)
  const expanded = isDir && isExpanded(relPath)
  // 展开即懒加载：加载状态变化（含 invalidate 后清空）都会重跑该效果；
  // 错误态不自动重试，由占位行的重试按钮触发。
  const status = isDir ? nodeData(relPath)?.status : undefined
  useEffect(() => {
    if (expanded && status !== "error") {
      ensureLoaded(relPath)
    }
  }, [expanded, relPath, status, ensureLoaded])

  const name = itemName(item)
  return (
    <tr className="border-b transition-colors [contain-intrinsic-size:auto_37px] [content-visibility:auto] last:border-b-0 hover:bg-muted/50">
      <td className="px-3 py-2">
        <Checkbox
          checked={selection.has(relPath)}
          onCheckedChange={(checked) =>
            onToggleSelected(relPath, Boolean(checked))
          }
          aria-label={t("files.selectItem", { name })}
        />
      </td>
      <td className="overflow-hidden px-3 py-2">
        <div
          className="flex min-w-0 items-center gap-2"
          style={{ paddingInlineStart: depth * 16 }}
        >
          {isDir ? (
            <button
              type="button"
              className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              aria-expanded={expanded}
              aria-label={
                expanded ? t("files.collapseFolder") : t("files.expandFolder")
              }
              title={
                expanded ? t("files.collapseFolder") : t("files.expandFolder")
              }
              onClick={() => onToggleExpanded(relPath)}
            >
              <ChevronRightIcon
                className={cn(
                  "size-3.5 transition-transform duration-150",
                  expanded && "rotate-90"
                )}
              />
            </button>
          ) : (
            <span aria-hidden className="size-5 shrink-0" />
          )}
          {isDir ? (
            <FolderIcon className="size-4 shrink-0 text-primary" />
          ) : (
            <FileIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          {isDir ? (
            <Button
              variant="link"
              size="xs"
              className="min-w-0 shrink justify-start px-0"
              title={name}
              onClick={() => onEnterDir(relPath)}
            >
              <span className="truncate">{name}</span>
            </Button>
          ) : (
            <span className="truncate font-mono text-xs" title={name}>
              {name}
            </span>
          )}
        </div>
      </td>
      <td className="px-3 py-2 text-xs text-muted-foreground tabular-nums">
        {isDir ? "—" : formatBytes(item.size)}
      </td>
      <td className="px-3 py-2 text-xs text-muted-foreground">
        {item.mod_time ? new Date(item.mod_time).toLocaleString() : "—"}
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        <div className="flex gap-1">
          {!isDir ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t("files.downloadFile")}
              title={t("files.downloadFile")}
              onClick={() => onDownload(item)}
            >
              <DownloadIcon />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t("files.rename")}
            title={t("files.rename")}
            onClick={() => onRename(item)}
          >
            <PenLineIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t("common.copy")}
            title={t("common.copy")}
            onClick={() => onCopy(item)}
          >
            <CopyIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t("common.move")}
            title={t("common.move")}
            onClick={() => onMove(item)}
          >
            <MoveIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t("common.delete")}
            title={t("common.delete")}
            onClick={() => onDelete(item)}
          >
            <TrashIcon />
          </Button>
        </div>
      </td>
    </tr>
  )
}

/**
 * 展开目录的加载 / 失败占位行。缩进基准 = 复选框列(40) + 名称格内边距(12)
 * + 箭头槽(20) + gap(8) + 图标(16) + gap(8) = 104，与子行的名称起点对齐。
 */
function TreeStatusRow({
  row,
  retryNode,
}: {
  row: Extract<FileTreeRow, { kind: "status" }>
  retryNode: (relPath: string) => void
}) {
  const { t } = useTranslation()
  const indent = 104 + row.depth * 16
  return (
    <tr className="border-b last:border-b-0">
      <td colSpan={5} className="px-3 py-2 text-xs text-muted-foreground">
        <div style={{ paddingInlineStart: indent }}>
          {row.status === "loading" ? (
            <span className="inline-flex items-center gap-1.5">
              <Spinner className="size-3.5" />
              {t("files.loading")}
            </span>
          ) : (
            <span className="inline-flex items-center gap-2">
              {t("files.loadFailed")}
              <Button
                size="xs"
                variant="outline"
                onClick={() => retryNode(row.relPath)}
              >
                {t("common.retry")}
              </Button>
            </span>
          )}
        </div>
      </td>
    </tr>
  )
}
