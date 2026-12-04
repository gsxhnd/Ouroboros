import { create } from "zustand"

import { DEFAULT_NAV_ORDER, NAV_ITEMS } from "@/app/nav"
import { moveNavPath, moveNavPathTo, normalizeNavOrder } from "@/lib/nav-order"

const STORAGE_KEY = "ourboros.nav-order"

function parseOrder(raw: string | null): string[] {
  if (!raw) {
    return [...DEFAULT_NAV_ORDER]
  }
  try {
    return normalizeNavOrder(JSON.parse(raw) as unknown, NAV_ITEMS)
  } catch {
    return [...DEFAULT_NAV_ORDER]
  }
}

function readOrder(): string[] {
  if (typeof window === "undefined") {
    return [...DEFAULT_NAV_ORDER]
  }
  try {
    return parseOrder(window.localStorage.getItem(STORAGE_KEY))
  } catch {
    return [...DEFAULT_NAV_ORDER]
  }
}

type NavOrderState = {
  /** 只存可排序项的 path；pinned 项固定在底部。 */
  order: string[]
  setOrder: (next: string[]) => void
  move: (path: string, direction: -1 | 1) => void
  moveTo: (path: string, targetPath: string) => void
  reset: () => void
}

/**
 * 导航顺序偏好。存在 localStorage（与主题 / 语言 / 侧栏宽度一致），
 * 不进服务端 SettingsDocument：这是纯浏览器侧的界面偏好。
 * 归一化保证旧偏好在导航项增减后仍然可用。
 */
export const useNavOrderStore = create<NavOrderState>()((set, get) => {
  const commit = (order: string[]) => {
    const normalized = normalizeNavOrder(order, NAV_ITEMS)
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // 隐私模式或配额不足时仍让本次会话生效。
    }
    set({ order: normalized })
  }

  return {
    order: readOrder(),
    setOrder: commit,
    move: (path, direction) =>
      commit(moveNavPath(get().order, path, direction, NAV_ITEMS)),
    moveTo: (path, targetPath) =>
      commit(moveNavPathTo(get().order, path, targetPath, NAV_ITEMS)),
    reset: () => commit([...DEFAULT_NAV_ORDER]),
  }
})

/** 跨标签同步：另一个标签改了顺序，本标签立即跟上。 */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) {
      return
    }
    useNavOrderStore.setState({ order: parseOrder(event.newValue) })
  })
}
