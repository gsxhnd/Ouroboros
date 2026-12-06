import { type CSSProperties } from "react"
import { m, useReducedMotion } from "motion/react"

import { MOTION_DURATION, MOTION_EASE } from "@/components/motion/reveal"
import { cn } from "cn"

export type OrbState = "running" | "stopped" | "offline"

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
        <m.span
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
            duration: MOTION_DURATION.base,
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
          className="overview-particle absolute inset-0"
          style={{ animationDelay: `${index * -0.9}s` }}
        />
      ))}
    </span>
  )
}
