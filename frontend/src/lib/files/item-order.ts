import type { ListItem } from "../types.ts"
import { itemName } from "./file-paths.ts"

export type SortKey = "name" | "size" | "mod_time"

/** 名称过滤：大小写不敏感的子串匹配；空过滤串放行全部。 */
export function filterItems(items: ListItem[], filter: string): ListItem[] {
  const query = filter.trim().toLowerCase()
  if (!query) {
    return items
  }
  return items.filter((item) => itemName(item).toLowerCase().includes(query))
}

/** 按当前排序键比较单个条目（不含目录优先规则）。 */
function compareItems(a: ListItem, b: ListItem, sortKey: SortKey): number {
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
}

/** 排序：目录永远排在文件前面，再按 sortKey / sortDir 比较。 */
export function sortItems(
  items: ListItem[],
  sortKey: SortKey,
  sortDir: "asc" | "desc"
): ListItem[] {
  const direction = sortDir === "asc" ? 1 : -1
  return [...items].sort((a, b) => {
    const aDir = Boolean(a.is_dir)
    const bDir = Boolean(b.is_dir)
    if (aDir !== bDir) {
      return aDir ? -1 : 1
    }
    return compareItems(a, b, sortKey) * direction
  })
}

/** 列表与文件树共用的「过滤 + 排序」：先过滤，再目录优先排序。 */
export function orderItems(
  items: ListItem[],
  filter: string,
  sortKey: SortKey,
  sortDir: "asc" | "desc"
): ListItem[] {
  return sortItems(filterItems(items, filter), sortKey, sortDir)
}
