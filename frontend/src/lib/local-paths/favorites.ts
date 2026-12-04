/**
 * 收藏的本地路径 = 存储页的本地存储节点（workspace 节点）。这里只放与
 * 节点/路径相关的纯逻辑，供 local-path-field 与 storage-store 共用。
 */

/** 本地存储节点里出现的收藏路径：按出现顺序去重（同名节点只留一个）。 */
export function localNodeFavoritePaths(
  nodes: { kind: string; local_path?: string }[]
): string[] {
  const seen = new Set<string>()
  const paths: string[] = []
  for (const node of nodes) {
    if (node.kind !== "local") {
      continue
    }
    const path = node.local_path?.trim()
    if (!path || seen.has(path)) {
      continue
    }
    seen.add(path)
    paths.push(path)
  }
  return paths
}

/** 收藏写入存储时的节点标签：取路径最后一段（兼容 / 与 \）。 */
export function favoritePathLabel(path: string): string {
  const segments = path.trim().split(/[\\/]/).filter(Boolean)
  return segments[segments.length - 1] ?? path.trim()
}
