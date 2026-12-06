import {
  Children,
  isValidElement,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useLocation, useOutlet } from "react-router"
import { AnimatePresence, animate, m, useReducedMotion } from "motion/react"

import { cn } from "cn"

/** 全站共用的缓动：先快后稳，用在页面、抽屉和数字上。 */
export const MOTION_EASE = [0.22, 1, 0.36, 1] as const

/**
 * 全站共用的时长。缓动早就集中成一个常量了，时长却散落着二十来个字面量，
 * 同一类动作（淡入、折叠、数字）因此快慢不一。收成三档后，新增动效只需要
 * 选「哪一档」，而不是再想一个数字。
 */
export const MOTION_DURATION = {
  /** 状态切换、淡出、微交互。 */
  fast: 0.18,
  /** 入场、折叠、列表项升起。 */
  base: 0.26,
  /** 整块内容入场、数字缓动。 */
  slow: 0.42,
} as const

/**
 * 页面级块间距，与 PageContainer 的 `gap-6` 对应。折叠一个直接子块时，
 * 父级的 gap 不会跟着消失，所以要用负 margin 把这段间距一并吃掉。
 */
export const PAGE_GAP = 24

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
 * 按 token 冻结一份值：token 变了才换新值，否则一直返回第一次的值。
 * 用来给 AnimatePresence 的退出层留住它自己那一帧的内容。
 * 走「渲染期修正 state」而不是 ref：冻结值本身要参与渲染，读 ref 会被
 * React 的 lint 规则判为不安全。
 */
function useFrozen<T>(value: T, token: string): T {
  const [frozen, setFrozen] = useState({ token, value })
  if (frozen.token !== token) {
    setFrozen({ token, value })
  }
  return frozen.value
}

/**
 * 路由切换时的交叉淡入。新旧两页叠在同一层里，新页盖在上面，
 * 避免 mode="wait" 先把主区清空再淡入。首次进入不播。
 * 系统开了「减少动态效果」时直接切页。
 *
 * 退出层渲染的是**旧页自己**的内容：`useOutlet()` 每次都返回当前路由的
 * 元素，直接当 children 传进 AnimatePresence，退出层会跟着 router context
 * 一起渲染新页——交叉淡入退化成新旧两层重影。所以按 pathname 冻结一份
 * 路由元素，路由变了才换。懒加载的 Suspense 也就放在这里，退出层自己
 * 带着自己的 fallback。
 */
export function PageTransition({ fallback }: { fallback?: ReactNode }) {
  const outlet = useOutlet()
  const { pathname } = useLocation()
  const reduced = useReducedMotion()
  const node = useFrozen(outlet, pathname)

  return (
    <AnimatePresence initial={false}>
      <m.div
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
                  duration: MOTION_DURATION.fast,
                  ease: MOTION_EASE,
                  zIndex: { duration: 0 },
                },
              }
        }
        transition={{
          duration: reduced ? 0 : MOTION_DURATION.fast,
          ease: MOTION_EASE,
        }}
      >
        <Suspense fallback={fallback}>{node}</Suspense>
      </m.div>
    </AnimatePresence>
  )
}

/**
 * 列表首次出现时逐项升起；之后由 AnimatePresence 接管增删：新增的项立即
 * 升起，删除的项折叠淡出，下面的内容跟着滑上来，不再整列重播，也不会
 * 瞬间跳动。逐项延迟只在首帧按子项数量分配，之后追加的项不再排队等待。
 *
 * 子项的进场动画直接写在 initial/animate 上，不依赖父级 variants 传播：
 * 中间隔着 AnimatePresence 时传播不会穿透，子项会永远停在初始帧——
 * 整片列表因此不可见。
 *
 * 间距由子项自己的 `pb-3` 承担、不用父级 `gap`：折叠时高度和这段内边距
 * 一起收到 0，就不需要靠负 margin 去抵消父级 gap 里那条永远消不掉的缝。
 */
export function Stagger({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const reduced = useReducedMotion()
  // 首帧的子项数量：决定逐项延迟；之后新增的项（下标 >= 首帧数量）立即出现。
  const [firstCount] = useState(() => Children.count(children))
  if (reduced) {
    // 没有退场动画就不需要「间距长在子项身上」，直接用父级 gap。
    return (
      <div className={cn("flex flex-col gap-3", className)}>{children}</div>
    )
  }
  return (
    <div className={cn("flex flex-col", className)}>
      <AnimatePresence>
        {Children.map(children, (child, index) =>
          child ? (
            <m.div
              key={isValidElement(child) ? (child.key ?? index) : index}
              className="pb-3"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: MOTION_DURATION.base,
                ease: MOTION_EASE,
                delay: index < firstCount ? index * 0.045 : 0,
              }}
              exit={{
                opacity: 0,
                height: 0,
                paddingBottom: 0,
                // 收起期间才裁剪内容，静止时不裁，输入框的焦点圈不会被切掉。
                overflow: "hidden",
                transition: {
                  height: {
                    duration: MOTION_DURATION.base,
                    ease: MOTION_EASE,
                  },
                  paddingBottom: {
                    duration: MOTION_DURATION.base,
                    ease: MOTION_EASE,
                  },
                  opacity: {
                    duration: MOTION_DURATION.fast,
                    ease: "easeOut",
                  },
                },
              }}
            >
              {child}
            </m.div>
          ) : null
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * 展开收起的高度动画：内容出现时从 0 平滑推开，消失时折叠回去，
 * 下面的内容跟着滑动而不是瞬间跳动。裁剪通过 ref 在动画开始/结束时
 * 挂上和摘掉，静止时不裁剪，输入框的焦点圈不会被切掉。
 *
 * `gap` 传父级的块间距（像素）：父级用 flex gap 时，折叠到 0 高的元素
 * 仍然占着那条缝，退出动画结束时元素卸载又会突然少 24px——中间补一段
 * 负 margin 让间距跟着一起收。
 */
export function Collapse({
  open,
  children,
  className,
  gap = 0,
}: {
  open: boolean
  children: ReactNode
  className?: string
  gap?: number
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
  const from = { height: 0, opacity: 0, marginTop: -gap }
  const to = { height: "auto", opacity: 1, marginTop: 0 }
  const transition = {
    duration: MOTION_DURATION.base,
    ease: MOTION_EASE,
  }
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <m.div
          key="content"
          ref={ref}
          className={className}
          initial={from}
          animate={to}
          exit={from}
          transition={transition}
          onAnimationStart={clip}
          onAnimationComplete={unclip}
        >
          {children}
        </m.div>
      ) : null}
    </AnimatePresence>
  )
}

/**
 * 入场动画：淡入 + 按来向位移。delay 用来把几张卡片和卡片内的元素错峰
 * 排开；系统开启减少动态效果时直接渲染静态内容。
 */
export function Reveal({
  children,
  className,
  delay = 0,
  from = "up",
  distance = 12,
}: {
  children: ReactNode
  className?: string
  delay?: number
  from?: "up" | "down" | "left" | "right" | "scale"
  distance?: number
}) {
  const reduced = useReducedMotion()
  if (reduced) {
    return <div className={className}>{children}</div>
  }
  const offset = {
    up: { x: 0, y: distance },
    down: { x: 0, y: -distance },
    left: { x: -distance, y: 0 },
    right: { x: distance, y: 0 },
    scale: { x: 0, y: 0 },
  }[from]
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, ...offset, scale: from === "scale" ? 0.94 : 1 }}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      transition={{
        duration: MOTION_DURATION.slow,
        ease: MOTION_EASE,
        delay,
      }}
    >
      {children}
    </m.div>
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
    <m.span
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

/**
 * 数值从旧值缓动到新值，再按 format 输出。format 是 effect 依赖，
 * 调用方应传稳定引用（例如模块级的 formatBytes）。
 */
export function AnimatedValue({
  value,
  format,
  className,
}: {
  value: number
  format: (value: number) => string
  className?: string
}) {
  const reduced = useReducedMotion()
  const current = useRef(value)
  const [display, setDisplay] = useState(() => format(value))

  useEffect(() => {
    const from = current.current
    if (reduced || from === value) {
      current.current = value
      setDisplay(format(value))
      return
    }
    const controls = animate(from, value, {
      duration: MOTION_DURATION.slow,
      ease: MOTION_EASE,
      onUpdate: (next) => {
        current.current = next
        setDisplay(format(next))
      },
    })
    return () => controls.stop()
  }, [reduced, value, format])

  return <span className={cn("tabular-nums", className)}>{display}</span>
}
