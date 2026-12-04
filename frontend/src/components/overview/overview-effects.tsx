import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { animate, motion, useReducedMotion } from "motion/react"
import { CloudIcon } from "lucide-react"

import { MOTION_EASE } from "@/components/motion/reveal"
import { cn } from "cn"

export type OrbState = "running" | "stopped" | "offline"

const ORB_TONE: Record<OrbState, string> = {
  running: "var(--primary)",
  stopped: "var(--warning)",
  offline: "var(--destructive)",
}

/**
 * 概览页共用的入场动画：淡入 + 按来向位移。delay 用来把几张卡片和
 * 卡片内的元素错峰排开；系统开启减少动态效果时直接渲染静态内容。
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
    <motion.div
      className={className}
      initial={{ opacity: 0, ...offset, scale: from === "scale" ? 0.94 : 1 }}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      transition={{ duration: 0.42, ease: MOTION_EASE, delay }}
    >
      {children}
    </motion.div>
  )
}

/**
 * rclone 连接状态光环：运行时外圈旋转并带一颗卫星点，核心缓慢呼吸；
 * 停止与离线退成静态的警示色，不再消耗动画。
 */
export function StatusOrb({ state }: { state: OrbState }) {
  const reduced = useReducedMotion()
  const animated = state === "running" && !reduced
  const tone = ORB_TONE[state]
  const style = { "--orb-tone": tone } as CSSProperties

  return (
    <span
      aria-hidden
      className="relative grid size-12 shrink-0 place-items-center"
      style={style}
    >
      {animated ? (
        <>
          <span
            aria-hidden
            className="overview-orbit-ring absolute inset-0 rounded-full"
          />
          <span
            aria-hidden
            className="overview-orbit-dot absolute inset-0 rounded-full"
          />
        </>
      ) : null}
      <motion.span
        aria-hidden
        className={cn(
          "relative grid size-9 place-items-center rounded-full ring-1 transition-colors duration-300",
          state === "running" && "bg-primary/10 text-primary ring-primary/40",
          state === "stopped" &&
            "bg-warning/10 text-warning-foreground ring-warning/40",
          state === "offline" &&
            "bg-destructive/10 text-destructive ring-destructive/40"
        )}
        animate={animated ? { scale: [1, 1.07, 1] } : { scale: 1 }}
        transition={
          animated
            ? { duration: 2.4, repeat: Infinity, ease: "easeInOut" }
            : { duration: 0.2 }
        }
      >
        <CloudIcon className="size-4" />
      </motion.span>
    </span>
  )
}

/**
 * 三段状态灯：像信号格一样用点亮段数表达状态（离线 1 / 停止 2 / 运行 3），
 * 颜色同时区分好坏，运行时三段依次呼吸。界面上不显示任何状态文字，
 * 状态语义只通过 aria-label 提供给读屏。
 */
export function ConnectionStatusLights({
  state,
  label,
  size = "md",
  decorative = false,
}: {
  state: OrbState
  label: string
  /** sm 用于顶栏芯片，md 用于详情面板等宽裕位置。 */
  size?: "sm" | "md"
  /** 装饰用法不参与无障碍树，语义由外层按钮提供。 */
  decorative?: boolean
}) {
  const reduced = useReducedMotion()
  const level = state === "running" ? 3 : state === "stopped" ? 2 : 1
  const tone =
    state === "running"
      ? "var(--success)"
      : state === "stopped"
        ? "var(--warning)"
        : "var(--destructive)"
  const compact = size === "sm"
  const heights = compact
    ? ["h-1.5", "h-2.5", "h-3.5"]
    : ["h-2", "h-3.5", "h-5"]

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-end justify-center rounded-lg bg-muted/50 ring-1 ring-foreground/10",
        compact ? "h-5 w-8 gap-0.5 px-1 pb-1" : "h-7 w-12 gap-1 px-1.5 pb-1.5"
      )}
      style={{ "--signal-tone": tone } as CSSProperties}
      {...(decorative
        ? { "aria-hidden": true as const }
        : { role: "img", "aria-label": label })}
    >
      {heights.map((height, index) => (
        <motion.span
          key={height}
          className={cn(
            "w-1 rounded-full",
            height,
            index < level ? "overview-signal-bar" : "bg-foreground/15",
            state === "running" && !reduced && "overview-signal-pulse"
          )}
          style={{ animationDelay: `${index * 0.18}s` }}
          initial={reduced ? false : { opacity: 0, scaleY: 0.4 }}
          animate={{ opacity: 1, scaleY: 1 }}
          transition={{
            duration: 0.34,
            ease: MOTION_EASE,
            delay: reduced ? 0 : 0.16 + index * 0.06,
          }}
        />
      ))}
    </span>
  )
}

/** 带扩散光点的 LIVE 标记，用于实时吞吐卡。 */
export function LivePulse({
  active,
  label,
}: {
  active: boolean
  label: string
}) {
  const reduced = useReducedMotion()
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase transition-colors duration-300",
        active
          ? "bg-success/12 text-success-foreground"
          : "bg-muted text-muted-foreground"
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full transition-colors duration-300",
          active ? "bg-success" : "bg-muted-foreground/50",
          active && !reduced && "overview-live-dot"
        )}
      />
      {label}
    </span>
  )
}

/** 中轴连线上匀速穿行的三颗粒子，只有链路真的在流动时才出现。 */
export function FlowParticles({ active }: { active: boolean }) {
  const reduced = useReducedMotion()
  if (!active || reduced) {
    return null
  }
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-x-1 top-1/2 h-2 -translate-y-1/2"
    >
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="overview-particle absolute"
          style={{ animationDelay: `${index * -0.9}s` }}
        />
      ))}
    </span>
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
      duration: 0.6,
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
