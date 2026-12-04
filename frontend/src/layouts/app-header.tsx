import { useTranslation } from "react-i18next"
import { Link } from "react-router"
import {
  MenuIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SunIcon,
} from "lucide-react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"

import { CommandPalette } from "@/layouts/command-palette"
import { RcloneStatusChip } from "@/layouts/rclone-status-chip"
import { Button } from "@/components/ui/button"
import { MOTION_EASE } from "@/components/motion/reveal"
import { useTheme } from "@/app/providers/theme-provider"
import { Separator } from "@/components/ui/separator"
import { Hint } from "@/components/common/hint"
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

/** 品牌：衔尾环图标 + 名称，点一下回到首页（/ 会重定向到概览）。 */
function Brand() {
  return (
    <Link
      to="/"
      className="flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <img
        src="/favicon.svg"
        alt=""
        aria-hidden
        className="size-5 shrink-0"
        draggable={false}
      />
      <span className="truncate font-heading text-sm font-semibold tracking-tight">
        Ourboros
      </span>
    </Link>
  )
}

/**
 * 顶栏横跨整个窗口，压在侧边栏和主区上方：左侧是侧边栏开关（桌面折叠 /
 * 展开，移动端唤出抽屉）与品牌，右侧一簇快捷控制（命令面板、主题切换）。
 * 桌面壳时代为了给红绿灯让位，曾把侧边栏拉到全高、顶栏只占主区列，
 * 回到浏览器后没有这个约束，顶栏与下方两栏对齐反而更稳。
 * rclone 状态常驻顶栏中间的状态芯片（点开可看详情与启停），语言切换收进
 * 命令面板。图标按钮的名称用统一的悬浮提示（Hint）。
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
  const themeLabel = theme === "dark" ? t("shell.toLight") : t("shell.toDark")

  return (
    <header
      className={cn(
        "flex shrink-0 items-center justify-between gap-3 border-b bg-background px-3",
        headerHeight
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <Hint content={sidebarLabel} side="bottom">
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0"
            aria-label={sidebarLabel}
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
        </Hint>
        <Brand />
      </div>
      <div className="flex min-w-0 flex-1 justify-center px-2">
        <RcloneStatusChip />
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <CommandPalette />

        <Separator orientation="vertical" className="mx-1 h-4" />
        <Hint content={themeLabel} side="bottom">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={themeLabel}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            <ThemeGlyph dark={theme === "dark"} />
          </Button>
        </Hint>
      </div>
    </header>
  )
}
