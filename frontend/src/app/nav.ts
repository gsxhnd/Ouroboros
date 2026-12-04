import {
  FolderOpenIcon,
  FolderSymlinkIcon,
  FolderSyncIcon,
  GaugeIcon,
  HardDriveIcon,
  SettingsIcon,
  TerminalSquareIcon,
  type LucideIcon,
} from "lucide-react"

import { groupNavItems, type NavOrderItem } from "@/lib/nav-order"

/**
 * 导航注册表：路径、语言键与图标只在这里定义一次。
 * 这份数组是「默认顺序」；用户在设置里调整后，运行时顺序由
 * navigation-preferences store 提供，侧栏 / 命令面板 / 页面标题都读同一份。
 */
export type NavItem = NavOrderItem & {
  /** 菜单图标。 */
  icon: LucideIcon
}

export type NavGroup = {
  id: string
  labelKey: string
  items: NavItem[]
}

const workspace = {
  groupId: "workspace",
  groupLabelKey: "nav.workspace",
}

const system = {
  groupId: "system",
  groupLabelKey: "nav.system",
}

export const NAV_ITEMS: NavItem[] = [
  {
    ...workspace,
    path: "/overview",
    labelKey: "nav.overview",
    icon: GaugeIcon,
  },
  { ...workspace, path: "/tasks", labelKey: "nav.tasks", icon: FolderSyncIcon },
  { ...workspace, path: "/files", labelKey: "nav.files", icon: FolderOpenIcon },
  {
    ...workspace,
    path: "/mounts",
    labelKey: "nav.mounts",
    icon: FolderSymlinkIcon,
  },
  {
    ...workspace,
    path: "/storages",
    labelKey: "nav.storages",
    icon: HardDriveIcon,
  },
  {
    ...system,
    path: "/api",
    labelKey: "nav.api",
    icon: TerminalSquareIcon,
  },
  {
    ...system,
    path: "/settings",
    labelKey: "nav.settings",
    icon: SettingsIcon,
    pinned: true,
  },
]

/** 出厂顺序，也是「重置排序」的目标。 */
export const DEFAULT_NAV_ORDER: string[] = NAV_ITEMS.filter(
  (item) => !item.pinned
).map((item) => item.path)

/** 默认分组，仅作为结构参考；运行时分组由 orderedNavItems + groupNavItems 得到。 */
export const NAV_GROUPS: NavGroup[] = groupNavItems(NAV_ITEMS)

/** 钉在侧边栏底部的导航项（设置等工具入口）。 */
export const PINNED_NAV_ITEMS: NavItem[] = NAV_ITEMS.filter(
  (item) => item.pinned
)
