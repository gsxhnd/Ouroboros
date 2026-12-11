import { useTranslation } from "react-i18next"

import { cn } from "cn"

type Tone = "ok" | "busy" | "bad" | "idle"

/** 已知状态的色调；文案统一走 status.* 语言包，未知状态原样显示。 */
const STATUS_TONES: Record<string, Tone> = {
  running: "ok",
  mounted: "ok",
  succeeded: "ok",
  completed: "ok",
  starting: "busy",
  stopping: "busy",
  queued: "busy",
  cancelling: "busy",
  downloading: "busy",
  verifying: "busy",
  extracting: "busy",
  failed: "bad",
  partial_failed: "bad",
  stopped: "idle",
  cancelled: "idle",
  expired: "bad",
}

const TONE_CLASS: Record<Tone, string> = {
  ok: "bg-success/12 text-success-foreground",
  busy: "bg-warning/15 text-warning-foreground",
  bad: "bg-destructive/10 text-destructive-foreground",
  idle: "bg-muted text-muted-foreground",
}

const DOT_CLASS: Record<Tone, string> = {
  ok: "bg-success",
  busy: "status-live bg-warning [--status-live:var(--warning)]",
  bad: "bg-destructive",
  idle: "bg-muted-foreground/50",
}

/**
 * 任务、挂载、rclone 等状态的统一标签，颜色表达成功 / 进行中 / 失败 / 空闲。
 * 尺寸与圆角跟 Badge 对齐（h-5 + rounded-4xl）：两者经常出现在同一行里，
 * 以前一个是胶囊一个是方角，看起来像两套体系。
 */
export function StatusChip({ status }: { status: string | null }) {
  const { t } = useTranslation()
  if (!status) {
    return <span className="text-muted-foreground">—</span>
  }
  const tone = STATUS_TONES[status] ?? ("idle" as Tone)
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1.5 rounded-4xl px-2 text-xs font-medium whitespace-nowrap transition-colors duration-200",
        TONE_CLASS[tone]
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full transition-colors duration-200",
          DOT_CLASS[tone]
        )}
        aria-hidden
      />
      {t(`status.${status}`, { defaultValue: status })}
    </span>
  )
}
