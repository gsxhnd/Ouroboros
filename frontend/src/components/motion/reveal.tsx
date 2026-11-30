import { Children, useEffect, useRef, useState, type ReactNode } from "react"
import { useLocation } from "react-router"
import {
  AnimatePresence,
  animate,
  motion,
  useReducedMotion,
} from "motion/react"

import { cn } from "cn"

/** 全站共用的缓动：先快后稳，用在页面、抽屉和数字上。 */
export const MOTION_EASE = [0.22, 1, 0.36, 1] as const

const item = {
  hidden: { opacity: 0, y: 8 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: MOTION_EASE },
  },
}

/**
 * 设置子路由共用同一个外壳，切换分区时不重播整页动画，
 * 分区指示条才能在导航项之间滑动。
 */
function pageKey(pathname: string) {
  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return "/settings"
  }
  return pathname
}

/**
 * 路由切换时的交叉淡入。新旧两页叠在同一层里，新页盖在上面，
 * 避免 mode="wait" 先把主区清空再淡入。首次进入不播。
 * 系统开了「减少动态效果」时直接切页。
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const reduced = useReducedMotion()
  return (
    <AnimatePresence initial={false}>
      <motion.div
        key={pageKey(pathname)}
        className="absolute inset-0 flex min-h-0 flex-col"
        initial={reduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0, zIndex: 1 }}
        exit={
          reduced
            ? undefined
            : {
                opacity: 0,
                y: -6,
                zIndex: 0,
                transition: {
                  duration: 0.22,
                  ease: MOTION_EASE,
                  zIndex: { duration: 0 },
                },
              }
        }
        transition={{ duration: reduced ? 0 : 0.22, ease: MOTION_EASE }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

/** 列表第一次出现时逐项升起。之后增删不再重播整列。 */
export function Stagger({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const reduced = useReducedMotion()
  const classes = cn("flex flex-col gap-3", className)
  if (reduced) {
    return <div className={classes}>{children}</div>
  }
  return (
    <motion.div
      className={classes}
      initial="hidden"
      animate="show"
      variants={{ show: { transition: { staggerChildren: 0.045 } } }}
    >
      {Children.map(children, (child) =>
        child ? <motion.div variants={item}>{child}</motion.div> : null
      )}
    </motion.div>
  )
}

/** 导航里跟着当前项滑动的底色。layoutId 在同一棵树里必须唯一。 */
export function ActivePill({
  layoutId,
  className,
}: {
  layoutId: string
  className?: string
}) {
  const reduced = useReducedMotion()
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden
      initial={false}
      className={cn("absolute inset-0 rounded-lg", className)}
      transition={
        reduced
          ? { duration: 0 }
          : { type: "spring", bounce: 0.16, duration: 0.45 }
      }
    />
  )
}

/** 数字从当前值缓动到新值，用在概览的计数上。 */
export function CountUp({ value }: { value: number }) {
  const reduced = useReducedMotion()
  const current = useRef(value)
  const [display, setDisplay] = useState(value)

  useEffect(() => {
    const from = current.current
    if (reduced || from === value) {
      current.current = value
      setDisplay(value)
      return
    }
    const controls = animate(from, value, {
      duration: 0.55,
      ease: MOTION_EASE,
      onUpdate: (next) => {
        const rounded = Math.round(next)
        current.current = rounded
        setDisplay(rounded)
      },
    })
    return () => controls.stop()
  }, [reduced, value])

  return <span className="tabular-nums">{display}</span>
}
