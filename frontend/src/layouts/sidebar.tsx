import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { NavLink, useLocation } from "react-router"

import { buttonVariants } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { NAV_GROUPS, PINNED_NAV_ITEMS } from "@/app/nav"
import { ActivePill } from "@/components/motion/reveal"
import { Hint } from "@/components/common/hint"
import { useRcloneStore } from "@/stores/rclone-store"
import { cn } from "cn"

/**
 * 主导航：按「工作区 / 系统」分组排序，激活项由路由位置决定。
 * 宽度由外壳的可折叠面板决定；窄于图标轨时用容器查询收起文字，
 * 拖动过程中文字随真实宽度消失，而不是等状态切换后突然换一版。
 * 收成图标轨后（collapsed）名称改由悬浮提示补出，图标放大一档。
 * 展开 / 收起开关在顶栏（AppHeader）上；底部钉住设置入口与服务状态。
 */
export function Sidebar({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation()

  return (
    <aside className="sidebar-shell flex h-full min-h-0 w-full flex-col overflow-hidden bg-sidebar">
      <nav
        aria-label={t("nav.mainNav")}
        className="flex min-h-0 flex-1 flex-col gap-3 p-2"
      >
        {NAV_GROUPS.map((group, groupIndex) => (
          <div key={group.id} className="flex min-w-0 flex-col gap-1">
            {groupIndex > 0 ? (
              <Separator className="sidebar-collapsed-only mx-auto w-5" />
            ) : null}
            <p className="sidebar-expanded-only sidebar-collapses px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground">
              {t(group.labelKey)}
            </p>
            {group.items
              .filter((item) => !item.pinned)
              .map((item) => (
                <SidebarItem
                  key={item.path}
                  path={item.path}
                  label={t(item.labelKey)}
                  icon={<item.icon className="sidebar-nav-icon size-[18px]" />}
                  collapsed={collapsed}
                />
              ))}
          </div>
        ))}
      </nav>
      <div className="flex shrink-0 flex-col gap-1 border-t p-2">
        {PINNED_NAV_ITEMS.map((item) => (
          <SidebarItem
            key={item.path}
            path={item.path}
            label={t(item.labelKey)}
            icon={<item.icon className="sidebar-nav-icon size-[18px]" />}
            collapsed={collapsed}
          />
        ))}
        <SidebarStatus collapsed={collapsed} />
      </div>
    </aside>
  )
}

/**
 * 侧边栏底部的常驻 rclone 服务状态（原底部状态条并入这里）；
 * 图标轨里只保留状态圆点，运行中的圆点会轻轻呼吸，名称挪进悬浮提示。
 */
function SidebarStatus({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation()
  const status = useRcloneStore((state) => state.status)

  const offline = status === null
  const running = status?.running ?? false

  const label = offline
    ? t("shell.offline")
    : running
      ? status?.mode === "attached"
        ? t("shell.connected")
        : t("shell.running")
      : t("shell.stopped")
  const version = status?.version
    ? t("shell.rcloneVersion", { version: status.version })
    : ""
  const mode = status?.mode ? t(`overview.mode.${status.mode}`) : ""
  const dotClass = offline
    ? "bg-destructive"
    : running
      ? "status-live bg-success [--status-live:var(--success)]"
      : "bg-warning"

  return (
    <Hint
      content={
        collapsed
          ? [label, version, mode].filter(Boolean).join(" · ")
          : undefined
      }
      side="right"
    >
      <div
        className="sidebar-status flex flex-col gap-0.5 px-2.5 py-1.5 text-xs text-muted-foreground"
        role="status"
        aria-live="polite"
        aria-label={label}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn("size-2 shrink-0 rounded-full", dotClass)}
            aria-hidden
          />
          <span className="sidebar-expanded-only truncate text-[13px]">
            {label}
          </span>
        </div>
        {status?.version ? (
          <span className="sidebar-expanded-only sidebar-collapses truncate">
            {version}
            {mode ? ` · ${mode}` : ""}
          </span>
        ) : null}
      </div>
    </Hint>
  )
}

/** 导航项：真实 <a> 链接由 NavLink 渲染，激活态借用按钮样式保持一致的视觉密度。 */
function SidebarItem({
  path,
  label,
  icon,
  collapsed,
}: {
  path: string
  label: string
  icon: ReactNode
  collapsed: boolean
}) {
  const { pathname } = useLocation()
  const active = pathname === path || pathname.startsWith(`${path}/`)
  const link = (
    <NavLink
      to={path}
      // 收起后文字会从无障碍树里移除，名称改由 aria-label 提供。
      aria-label={collapsed ? label : undefined}
      className={cn(
        buttonVariants({ variant: "ghost", size: "lg" }),
        "sidebar-item relative w-full justify-start px-2.5",
        active
          ? "font-medium text-sidebar-accent-foreground hover:bg-transparent hover:text-sidebar-accent-foreground"
          : "text-muted-foreground"
      )}
    >
      {active ? (
        <ActivePill layoutId="sidebar-active" className="bg-sidebar-accent" />
      ) : null}
      <span className="relative z-10 flex min-w-0 items-center gap-2.5">
        {icon}
        <span className="sidebar-expanded-only truncate">{label}</span>
      </span>
    </NavLink>
  )

  return (
    <Hint content={collapsed ? label : undefined} side="right">
      {link}
    </Hint>
  )
}
