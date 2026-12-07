import type { RunLogEntry } from "../types.ts"

/** 预演清单里一个文件叶子，entry 保留动作、大小与错误信息。 */
export type ChangeFileNode = {
  kind: "file"
  name: string
  path: string
  entry: RunLogEntry
}

/** 预演清单里的目录节点，count 是递归包含的文件变更数。 */
export type ChangeDirNode = {
  kind: "dir"
  name: string
  path: string
  count: number
  children: ChangeTreeNode[]
}

export type ChangeTreeNode = ChangeFileNode | ChangeDirNode

type BuilderDir = {
  dirs: Map<string, BuilderDir>
  files: Map<string, ChangeFileNode>
}

function newBuilderDir(): BuilderDir {
  return { dirs: new Map(), files: new Map() }
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
})

/**
 * 把扁平的变更条目按路径组成目录树：目录在前、文件在后，按名称自然排序。
 * 同名文件只保留第一次出现的条目；后端已按 name+what 去重，这里兜底避免
 * 树里出现重复叶子。
 */
export function buildChangeTree(entries: RunLogEntry[]): ChangeTreeNode[] {
  const root = newBuilderDir()
  for (const entry of entries) {
    const segments = entry.name.split(/[\\/]+/).filter(Boolean)
    if (segments.length === 0) {
      continue
    }
    let dir = root
    for (let i = 0; i < segments.length - 1; i++) {
      const name = segments[i]!
      let next = dir.dirs.get(name)
      if (!next) {
        next = newBuilderDir()
        dir.dirs.set(name, next)
      }
      dir = next
    }
    const name = segments[segments.length - 1]!
    if (dir.files.has(name)) {
      continue
    }
    dir.files.set(name, {
      kind: "file",
      name,
      path: segments.join("/"),
      entry,
    })
  }
  return buildLevel(root, "").nodes
}

function buildLevel(
  dir: BuilderDir,
  base: string
): { nodes: ChangeTreeNode[]; count: number } {
  let count = dir.files.size
  const dirNodes: ChangeDirNode[] = []
  for (const [name, child] of dir.dirs) {
    const path = base ? base + "/" + name : name
    const built = buildLevel(child, path)
    count += built.count
    dirNodes.push({
      kind: "dir",
      name,
      path,
      count: built.count,
      children: built.nodes,
    })
  }
  dirNodes.sort((a, b) => collator.compare(a.name, b.name))
  const fileNodes = [...dir.files.values()].sort((a, b) =>
    collator.compare(a.name, b.name)
  )
  return { nodes: [...dirNodes, ...fileNodes], count }
}
