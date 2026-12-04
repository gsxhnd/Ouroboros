/**
 * 导航顺序的纯逻辑：只认路径字符串，不碰 React 或 localStorage。
 * 这里刻意只依赖一个最小结构，方便用 node --test 直接覆盖。
 */
export type NavOrderItem = {
  path: string
  labelKey: string
  groupId: string
  groupLabelKey: string
  /** 钉在底部的项（设置）不参与排序。 */
  pinned?: boolean
}

export type NavGroupShape<T extends NavOrderItem = NavOrderItem> = {
  id: string
  labelKey: string
  items: T[]
}

function sortable<T extends NavOrderItem>(items: T[]): T[] {
  return items.filter((item) => !item.pinned)
}

/**
 * 把任意来源的顺序归一化：未知路径丢弃、重复路径去重、缺失路径按默认顺序补齐。
 * 这样将来新增导航项时，即使用户存了旧的偏好也不会永久看不到它。
 */
export function normalizeNavOrder(
  order: unknown,
  items: NavOrderItem[]
): string[] {
  const defaults = sortable(items).map((item) => item.path)
  const valid = new Set(defaults)
  const seen = new Set<string>()
  const result: string[] = []

  if (Array.isArray(order)) {
    for (const value of order) {
      if (typeof value !== "string" || !valid.has(value) || seen.has(value)) {
        continue
      }
      seen.add(value)
      result.push(value)
    }
  }

  for (const path of defaults) {
    if (!seen.has(path)) {
      seen.add(path)
      result.push(path)
    }
  }
  return result
}

/** 按给定路径顺序返回完整导航项；pinned 项不会出现在结果里。 */
export function orderedNavItems<T extends NavOrderItem>(
  order: string[],
  items: T[]
): T[] {
  const byPath = new Map(sortable(items).map((item) => [item.path, item]))
  return normalizeNavOrder(order, items).map((path) => byPath.get(path)!)
}

/** 上移 / 下移一项；越界时返回归一化后的原顺序。 */
export function moveNavPath(
  order: string[],
  path: string,
  direction: -1 | 1,
  items: NavOrderItem[]
): string[] {
  const normalized = normalizeNavOrder(order, items)
  const from = normalized.indexOf(path)
  const to = from + direction
  if (from < 0 || to < 0 || to >= normalized.length) {
    return normalized
  }
  const next = [...normalized]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/** 拖拽落点：把 path 移到 targetPath 的位置。 */
export function moveNavPathTo(
  order: string[],
  path: string,
  targetPath: string,
  items: NavOrderItem[]
): string[] {
  const normalized = normalizeNavOrder(order, items)
  if (path === targetPath) {
    return normalized
  }
  const from = normalized.indexOf(path)
  const to = normalized.indexOf(targetPath)
  if (from < 0 || to < 0) {
    return normalized
  }
  const next = [...normalized]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/**
 * 把有序导航项按 groupId 还原成分组；分组的先后由第一项出现的位置决定，
 * 因此把 /api 拖到最前面时，「系统」标题也会跟着出现在最前面。
 */
export function groupNavItems<T extends NavOrderItem>(
  items: T[]
): NavGroupShape<T>[] {
  const groups = new Map<string, NavGroupShape<T>>()
  for (const item of items) {
    if (item.pinned) {
      continue
    }
    let group = groups.get(item.groupId)
    if (!group) {
      group = { id: item.groupId, labelKey: item.groupLabelKey, items: [] }
      groups.set(item.groupId, group)
    }
    group.items.push(item)
  }
  return [...groups.values()]
}
