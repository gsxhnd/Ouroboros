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

/**
 * 列表首次出现时逐项升起；之后由 AnimatePresence 接管增删——
 * 新增的项立即升起，删除的项折叠淡出，下面的内容跟着滑上来，
 * 不再整列重播，也不会瞬间跳动。
 */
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
      <AnimatePresence>
        {Children.map(children, (child) =>
          child ? (
            <motion.div
              variants={item}
              // 显式 initial 让后加入的项也从隐藏升起（首帧由父级编排逐项延迟）。
              initial={{ opacity: 0, y: 8 }}
              exit={{
                opacity: 0,
                height: 0,
                // 容器用 gap-3 撑开间距；折叠时同时吃掉上面的 12px，
                // 收起后不留残缝。overflow 收起期间才裁剪内容。
                marginTop: -12,
                overflow: "hidden",
                transition: {
                  height: { duration: 0.26, ease: MOTION_EASE },
                  marginTop: { duration: 0.26, ease: MOTION_EASE },
                  opacity: { duration: 0.16, ease: "easeOut" },
                },
              }}
            >
              {child}
            </motion.div>
          ) : null
        )}
      </AnimatePresence>
    </motion.div>
  )
}

/**
 * 展开收起的高度动画：内容出现时从 0 平滑推开，消失时折叠回去，
 * 下面的内容跟着滑动而不是瞬间跳动。裁剪通过 ref 在动画开始/结束时
 * 挂上和摘掉，静止时不裁剪，输入框的焦点圈不会被切掉。
 */
export function Collapse({
  open,
  children,
  className,
}: {
  open: boolean
  children: ReactNode
  className?: string
}) {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)

  const clip = () => {
    if (ref.current) {
      ref.current.style.overflow = "hidden"
    }
  }
  const unclip = () => {
    if (ref.current) {
      ref.current.style.overflow = ""
    }
  }

  if (reduced) {
    return open ? <div className={className}>{children}</div> : null
  }
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="content"
          ref={ref}
          className={className}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.26, ease: MOTION_EASE }}
          onAnimationStart={clip}
          onAnimationComplete={unclip}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}

/** 数据到达后整块内容淡入升起（null → 有），不做逐项编排。 */
export function Appear({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const reduced = useReducedMotion()
  if (reduced) {
    return <div className={className}>{children}</div>
  }
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: MOTION_EASE }}
    >
      {children}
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
