import { useTranslation } from "react-i18next"
import {
  MenuIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SunIcon,
} from "lucide-react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"

import { CommandPalette } from "@/layouts/command-palette"
import { Button } from "@/components/ui/button"
import { MOTION_EASE } from "@/components/motion/reveal"
import { useTheme } from "@/app/providers/theme-provider"
import { Separator } from "@/components/ui/separator"
import { cn } from "cn"

/** 顶栏高度：浏览器走响应式高度。 */
const headerHeight = "h-14 md:h-12"

/** 主题图标单独成组件，避免写在顶栏内部导致每次渲染都换类型。 */
function ThemeGlyph({ dark }: { dark: boolean }) {
  const reduced = useReducedMotion()
  const icon = dark ? <SunIcon /> : <MoonIcon />
  if (reduced) {
    return icon
  }
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={dark ? "sun" : "moon"}
        initial={{ opacity: 0, rotate: -30, scale: 0.7 }}
        animate={{ opacity: 1, rotate: 0, scale: 1 }}
        exit={{ opacity: 0, rotate: 30, scale: 0.7 }}
        transition={{ duration: 0.16, ease: MOTION_EASE }}
        className="flex"
      >
        {icon}
      </motion.span>
    </AnimatePresence>
  )
}

/**
 * 顶栏：左侧是侧边栏开关（桌面折叠 / 展开，移动端唤出抽屉），右侧一簇
 * 快捷控制（命令面板、主题切换）。品牌不占顶栏，rclone 启停归概览页与
 * 命令面板，服务状态常驻侧边栏底部，语言切换收进命令面板。顶栏与主区
 * 同底色（bg-muted/40），底边一条分隔线把工具行和内容分开。
 */
export function AppHeader({
  sidebarCollapsed,
  onToggleSidebar,
  mobile = false,
}: {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  /** 移动端（md 以下）：侧边栏开关变成唤出抽屉的菜单按钮。 */
  mobile?: boolean
}) {
  const { t } = useTranslation()
  const { theme, setTheme } = useTheme()
  const sidebarLabel = mobile
    ? t("shell.openMenu")
    : sidebarCollapsed
      ? t("shell.expandSidebar")
      : t("shell.collapseSidebar")

  return (
    <header
      className={cn(
        "flex shrink-0 items-center justify-between gap-3 border-b bg-muted/40 px-3",
        headerHeight
      )}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0"
        aria-label={sidebarLabel}
        title={sidebarLabel}
        onClick={onToggleSidebar}
      >
        {mobile ? (
          <MenuIcon />
        ) : sidebarCollapsed ? (
          <PanelLeftOpenIcon />
        ) : (
          <PanelLeftCloseIcon />
        )}
      </Button>
      <div className="flex shrink-0 items-center gap-1">
        <CommandPalette />

        <Separator orientation="vertical" className="mx-1 h-4" />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={theme === "dark" ? t("shell.toLight") : t("shell.toDark")}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        >
          <ThemeGlyph dark={theme === "dark"} />
        </Button>
      </div>
    </header>
  )
}
