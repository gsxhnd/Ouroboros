import { useTranslation } from "react-i18next"
import { NavLink, Outlet } from "react-router"
import { BinaryIcon, CableIcon, CommandIcon, ServerIcon } from "lucide-react"

import { PageHeader } from "@/components/common/page-header"
import { ActivePill } from "@/components/motion/reveal"
import { cn } from "cn"

/** 设置页的二级分区：顺序即导航顺序，路径是 /settings 下的子路由。 */
const SECTIONS = [
  {
    path: "connection",
    labelKey: "settings.sections.connection",
    icon: CableIcon,
  },
  {
    path: "binary",
    labelKey: "settings.sections.binary",
    icon: BinaryIcon,
  },
  {
    path: "shortcuts",
    labelKey: "settings.sections.shortcuts",
    icon: CommandIcon,
  },
  {
    path: "runtime",
    labelKey: "settings.sections.runtime",
    icon: ServerIcon,
  },
]

/**
 * 设置页布局：页头下的一行分区 Tab（下划线滑块跟着 ActivePill 滑动），
 * 不再嵌一张卡片式侧栏，避免和主侧边栏叠成两层。右侧内容区由
 * <Outlet /> 渲染 connection / binary / shortcuts / runtime。
 */
export function SettingsPage() {
  const { t } = useTranslation()

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden p-4 md:p-6">
      <PageHeader
        title={t("nav.settings")}
        description={t("nav.settingsHint")}
      />

      <nav
        className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/70"
        aria-label={t("settings.categories")}
      >
        {SECTIONS.map(({ path, labelKey, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            className={({ isActive }) =>
              cn(
                "relative flex shrink-0 items-center gap-2 px-3 py-2.5 text-sm transition-colors",
                isActive
                  ? "font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive ? (
                  <ActivePill
                    layoutId="settings-section"
                    className="inset-x-0 top-auto bottom-0 -mb-px h-0.5 rounded-full bg-primary"
                  />
                ) : null}
                <Icon className="relative z-10 size-4 shrink-0" />
                <span className="relative z-10 truncate">{t(labelKey)}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 pb-1">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
