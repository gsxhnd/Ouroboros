import { useMemo } from "react"

import { NAV_ITEMS, PINNED_NAV_ITEMS } from "@/app/nav"
import { groupNavItems, orderedNavItems } from "@/lib/nav-order"
import { useNavOrderStore } from "@/stores/navigation-preferences-store"

/** 参与排序的导航项（不含固定在底部的设置）。 */
export function useSortableNavItems() {
  const order = useNavOrderStore((state) => state.order)
  return useMemo(() => orderedNavItems(order, NAV_ITEMS), [order])
}

/** 全部导航项：自定义顺序 + 固定项，供命令面板与页面标题使用。 */
export function useNavItems() {
  const items = useSortableNavItems()
  return useMemo(() => [...items, ...PINNED_NAV_ITEMS], [items])
}

/** 当前顺序的分组导航项，供侧栏使用。 */
export function useNavGroups() {
  const items = useSortableNavItems()
  return useMemo(() => groupNavItems(items), [items])
}
