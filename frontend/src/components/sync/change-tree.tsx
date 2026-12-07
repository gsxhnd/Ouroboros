import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { ChevronDownIcon, FileIcon, FolderIcon } from "lucide-react"

import type { RunLogEntry } from "@/lib/types"
import { buildChangeTree, type ChangeTreeNode } from "@/lib/sync/change-tree"
import { transferActionLabel } from "@/lib/sync/labels"
import { formatBytes } from "@/lib/format"
import { cn } from "cn"

/**
 * 预演变更树：按目录折叠展示文件级变更，目录节点带递归文件计数。
 * 使用原生 details/summary，默认展开，长清单在内部滚动，避免把整页撑高。
 */
export function ChangeTree({ entries }: { entries: RunLogEntry[] }) {
  const nodes = useMemo(() => buildChangeTree(entries), [entries])
  return (
    <div className="max-h-96 overflow-auto rounded-lg border border-border/60 bg-muted/20 p-1">
      <ChangeNodes nodes={nodes} />
    </div>
  )
}

function ChangeNodes({ nodes }: { nodes: ChangeTreeNode[] }) {
  return (
    <ul className="flex flex-col">
      {nodes.map((node) => (
        <TreeNode key={node.path} node={node} />
      ))}
    </ul>
  )
}

function TreeNode({ node }: { node: ChangeTreeNode }) {
  const { t } = useTranslation()
  if (node.kind === "file") {
    const action = transferActionLabel(node.entry.what, t)
    return (
      <li
        className="flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 font-mono text-xs hover:bg-muted/50"
        title={node.path}
      >
        <FileIcon
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-hidden
        />
        <span className="min-w-0 truncate text-foreground">{node.name}</span>
        {action ? (
          <span
            className={cn(
              "shrink-0 text-muted-foreground",
              node.entry.what === "deleting" && "text-warning-foreground"
            )}
          >
            · {action}
          </span>
        ) : null}
        {node.entry.error ? (
          <span className="min-w-0 truncate text-destructive">
            — {node.entry.error}
          </span>
        ) : null}
        {node.entry.size ? (
          <span className="ms-auto shrink-0 text-[11px] whitespace-nowrap text-muted-foreground">
            {formatBytes(node.entry.size)}
          </span>
        ) : null}
      </li>
    )
  }

  return (
    <li>
      <details className="group" open>
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1 text-xs hover:bg-muted/50">
          <ChevronDownIcon
            className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0"
            aria-hidden
          />
          <FolderIcon
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="min-w-0 truncate font-mono">{node.name}</span>
          <span className="ms-auto shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground tabular-nums">
            {t("sync.changeTreeItems", { count: node.count })}
          </span>
        </summary>
        <div className="ms-3 border-s border-border/50 ps-2">
          <ChangeNodes nodes={node.children} />
        </div>
      </details>
    </li>
  )
}
