import type { ListItem } from "../types.ts"
import { itemName, joinRemote } from "./file-paths.ts"
import { sortItems, type SortKey } from "./item-order.ts"

/** 一个已展开目录的加载状态；undefined 表示尚未请求过。 */
export type TreeNodeData =
  | { status: "loading" }
  | { status: "ready"; items: ListItem[] }
  | { status: "error" }

/**
 * 文件树展平后的一行。item 的 path 被覆写为「相对当前目录的路径」
 * （relPath），页面所有操作（下载 / 删除 / 复制 / 移动 / 重命名）都按
 * joinRemote(currentRemote, path) 拼目标，与列表模式的名称语义对齐。
 */
export type FileTreeRow =
  | { kind: "item"; item: ListItem; relPath: string; depth: number }
  | {
      kind: "status"
      relPath: string
      depth: number
      status: "loading" | "error"
    }

/**
 * 把当前目录与已加载的子目录缓存展平成可见行：每层都套用目录优先排序，
 * 展开但未就绪的目录渲染为 loading / error 占位行。
 *
 * 过滤按「命中分支」保留：名称命中，或已加载的后代里有命中。若只按
 * 各层名称过滤，过滤词落在深层时会连同祖先目录一起被藏掉，树里就再也
 * 找不到子项；后代未加载的目录无法判断，与列表模式一样按名称处理。
 */
export function buildFileTreeRows({
  rootItems,
  filter,
  sortKey,
  sortDir,
  isExpanded,
  nodeData,
}: {
  rootItems: ListItem[]
  filter: string
  sortKey: SortKey
  sortDir: "asc" | "desc"
  isExpanded: (relPath: string) => boolean
  nodeData: (relPath: string) => TreeNodeData | undefined
}): FileTreeRow[] {
  const query = filter.trim().toLowerCase()
  const keeps = (entry: ListItem, relPath: string): boolean => {
    if (!query || itemName(entry).toLowerCase().includes(query)) {
      return true
    }
    if (!entry.is_dir) {
      return false
    }
    const data = nodeData(relPath)
    if (data === undefined || data.status !== "ready") {
      return false
    }
    return data.items.some((child) =>
      keeps(child, joinRemote(relPath, itemName(child)))
    )
  }

  const rows: FileTreeRow[] = []
  const walk = (items: ListItem[], parentRel: string, depth: number) => {
    for (const entry of sortItems(items, sortKey, sortDir)) {
      const relPath = joinRemote(parentRel, itemName(entry))
      if (!keeps(entry, relPath)) {
        continue
      }
      rows.push({
        kind: "item",
        item: { ...entry, path: relPath },
        relPath,
        depth,
      })
      if (!entry.is_dir || !isExpanded(relPath)) {
        continue
      }
      const data = nodeData(relPath)
      if (data === undefined || data.status === "loading") {
        rows.push({
          kind: "status",
          relPath,
          depth: depth + 1,
          status: "loading",
        })
      } else if (data.status === "error") {
        rows.push({
          kind: "status",
          relPath,
          depth: depth + 1,
          status: "error",
        })
      } else {
        walk(data.items, relPath, depth + 1)
      }
    }
  }
  walk(rootItems, "", 0)
  return rows
}
