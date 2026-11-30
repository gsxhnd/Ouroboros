import { useEffect, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"

import { MOTION_EASE } from "@/components/motion/reveal"

/**
 * 移动端（md 以下）抽屉式侧边栏：从左滑出，覆盖在内容之上。
 * 复用桌面 <Sidebar> 的内容；点击导航链接、背景或按 Esc 关闭。
 * 桌面布局不渲染它。关闭时先滑出再卸载。
 */
export function MobileSidebar({
  open,
  onOpenChange,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const reduced = useReducedMotion()

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onOpenChange(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onOpenChange])

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="mobile-nav-backdrop"
          aria-hidden
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.2 }}
          onClick={() => onOpenChange(false)}
        />
      ) : null}
      {open ? (
        <motion.aside
          key="mobile-nav"
          role="dialog"
          aria-modal="true"
          aria-label={t("nav.mainNav")}
          className="fixed inset-y-0 left-0 z-50 w-64 bg-sidebar shadow-xl outline-none md:hidden"
          initial={reduced ? { opacity: 0 } : { x: "-100%" }}
          animate={{ x: 0, opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { x: "-100%" }}
          transition={{ duration: reduced ? 0.12 : 0.28, ease: MOTION_EASE }}
          onClick={(event) => {
            // 点到导航链接即完成一次跳转，顺势收起抽屉。
            if ((event.target as HTMLElement).closest("a")) {
              onOpenChange(false)
            }
          }}
        >
          {children}
        </motion.aside>
      ) : null}
    </AnimatePresence>
  )
}
