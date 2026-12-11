import type { ReactNode } from "react"

import { useTranslation } from "react-i18next"
import { RefreshCcwIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

/**
 * 空状态提示：可选图标与行动按钮，引导第一步操作；
 * 纯文本用法保持兼容（详情页、二进制等场景没有可执行的入口）。
 */
export function EmptyHint({
  icon,
  action,
  children,
}: {
  icon?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex animate-in flex-col items-center justify-center rounded-xl bg-card px-6 py-12 text-center ring-1 ring-foreground/10 duration-300 fade-in-0">
      {icon ? (
        <span
          className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground [&>svg]:size-5"
          aria-hidden
        >
          {icon}
        </span>
      ) : null}
      <p className="max-w-md text-sm text-pretty text-muted-foreground">
        {children}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

/** 风险提示：rclone 未运行、双向同步影响等，跟成功/进行中状态共用警告色。 */
export function WarningNote({ children }: { children: ReactNode }) {
  return (
    <p className="animate-in rounded-lg bg-warning/10 px-3 py-2 text-sm leading-relaxed text-pretty text-warning-foreground ring-1 ring-warning/30 duration-200 fade-in-0 slide-in-from-top-1">
      {children}
    </p>
  )
}

/**
 * 加载失败提示：错误信息 + 重试按钮，跟 destructive 状态共用错误色。
 * 页面必须把它和空状态区分开——加载失败不能伪装成「还没有数据」。
 */
export function ErrorNote({
  children,
  onRetry,
}: {
  children: ReactNode
  onRetry?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div
      role="alert"
      className="flex animate-in flex-wrap items-center justify-between gap-2 rounded-lg bg-destructive/10 px-3 py-2 ring-1 ring-destructive/30 duration-200 fade-in-0 slide-in-from-top-1"
    >
      <p className="text-destructive-foreground min-w-0 flex-1 text-sm leading-relaxed text-pretty break-all">
        {children}
      </p>
      {onRetry ? (
        <Button size="xs" variant="outline" onClick={onRetry}>
          <RefreshCcwIcon data-icon="inline-start" />
          {t("common.retry")}
        </Button>
      ) : null}
    </div>
  )
}
