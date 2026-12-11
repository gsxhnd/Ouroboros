import { useCallback, useMemo, useRef, useState } from "react"

import type { TreeNodeData } from "@/lib/files/file-tree"
import { itemName, joinRemote } from "@/lib/files/file-paths"
import type { ListItem } from "@/lib/types"

/** 每个位置（rootKey）一份：relPath → 该目录的加载状态。 */
type NodesState = Map<string, Map<string, TreeNodeData>>

const EMPTY_NODE_MAP: Map<string, TreeNodeData> = new Map()
const EMPTY_EXPANDED: Set<string> = new Set()

/**
 * 文件树的懒加载数据源：只在目录首次展开时请求该子目录并缓存，
 * 展开状态与缓存都按位置（rootKey）隔离，切换目录后再回来不丢展开。
 * invalidate 清空缓存并作废在途请求，由挂载行的效果重新拉取。
 */
export function useFileTree({
  rootKey,
  rootItems,
  fetchChildren,
}: {
  /** 当前位置标识：切换 remote / 路径即换一份树数据。 */
  rootKey: string
  /** 当前目录（树根）的条目，由页面的 list() 负责拉取。 */
  rootItems: ListItem[]
  /** 按「相对当前目录的路径」拉取该目录的子条目。 */
  fetchChildren: (relPath: string) => Promise<ListItem[]>
}) {
  const [nodes, setNodes] = useState<NodesState>(() => new Map())
  const [expandedSets, setExpandedSets] = useState<Map<string, Set<string>>>(
    () => new Map()
  )
  // 每次 invalidate 递增：在途请求的结果带代数比对，过期即丢弃。
  const generationRef = useRef(0)
  // 在途请求按 代数+位置+路径 去重，StrictMode 双跑也只发一次。
  const inFlightRef = useRef<Set<string>>(new Set())

  const rootNodes = nodes.get(rootKey) ?? EMPTY_NODE_MAP
  const rootExpanded = expandedSets.get(rootKey) ?? EMPTY_EXPANDED

  const setNode = useCallback(
    (relPath: string, data: TreeNodeData | null) => {
      setNodes((previous) => {
        const inner = new Map(previous.get(rootKey) ?? EMPTY_NODE_MAP)
        if (data === null) {
          inner.delete(relPath)
        } else {
          inner.set(relPath, data)
        }
        const next = new Map(previous)
        next.set(rootKey, inner)
        return next
      })
    },
    [rootKey]
  )

  const load = useCallback(
    (relPath: string, force = false) => {
      if (!force && rootNodes.has(relPath)) {
        return
      }
      const ticket =
        String(generationRef.current) + "\u0000" + rootKey + "\u0000" + relPath
      if (inFlightRef.current.has(ticket)) {
        return
      }
      inFlightRef.current.add(ticket)
      const generation = generationRef.current
      setNode(relPath, { status: "loading" })
      fetchChildren(relPath)
        .then((items) => {
          if (generation === generationRef.current) {
            setNode(relPath, { status: "ready", items })
          }
        })
        .catch(() => {
          if (generation === generationRef.current) {
            setNode(relPath, { status: "error" })
          }
        })
        .finally(() => {
          inFlightRef.current.delete(ticket)
        })
    },
    // rootNodes 只用于「已加载则跳过」的判断，随每次节点更新换新引用。
    [rootKey, rootNodes, fetchChildren, setNode]
  )

  const ensureLoaded = useCallback(
    (relPath: string) => {
      load(relPath)
    },
    [load]
  )

  const retryNode = useCallback(
    (relPath: string) => {
      setNode(relPath, null)
      load(relPath, true)
    },
    [setNode, load]
  )

  const toggleExpanded = useCallback(
    (relPath: string) => {
      setExpandedSets((previous) => {
        const inner = new Set(previous.get(rootKey) ?? EMPTY_EXPANDED)
        if (inner.has(relPath)) {
          inner.delete(relPath)
        } else {
          inner.add(relPath)
        }
        const next = new Map(previous)
        next.set(rootKey, inner)
        return next
      })
    },
    [rootKey]
  )

  /** 刷新 / 变更后调用：清空全部子目录缓存，挂载中的展开行会自动重拉。 */
  const invalidate = useCallback(() => {
    generationRef.current += 1
    setNodes(new Map())
  }, [])

  /**
   * 所有已加载条目 → 相对当前目录的路径。选中集合以该路径为键，
   * 批量操作据此拼出每个条目的 remote，跨目录多选因此成立。
   */
  const entryByPath = useMemo(() => {
    const map = new Map<string, ListItem>()
    for (const entry of rootItems) {
      const name = itemName(entry)
      map.set(name, { ...entry, path: name })
    }
    for (const [relPath, data] of rootNodes) {
      if (data.status !== "ready") {
        continue
      }
      for (const entry of data.items) {
        const path = joinRemote(relPath, itemName(entry))
        map.set(path, { ...entry, path })
      }
    }
    return map
  }, [rootItems, rootNodes])

  return {
    nodeData: useCallback(
      (relPath: string) => rootNodes.get(relPath),
      [rootNodes]
    ),
    isExpanded: useCallback(
      (relPath: string) => rootExpanded.has(relPath),
      [rootExpanded]
    ),
    ensureLoaded,
    retryNode,
    toggleExpanded,
    invalidate,
    entryByPath,
  }
}
