import { Component, type ReactNode } from "react"

import i18n from "@/i18n"

type ErrorBoundaryProps = {
  children: ReactNode
  /** 变化时自动清除错误态：让出错页面可以通过导航恢复，而不是整站卡死。 */
  resetKey?: string
  /** 自定义兜底界面；在 Router 内提供时可以带上“回到首页”按钮。 */
  fallback?: ReactNode
}
type ErrorBoundaryState = { failed: boolean; resetKey: string | undefined }

/**
 * 兜底边界：页面渲染抛错或懒加载 chunk 失败时给出可操作的界面，而不是
 * 白屏。resetKey（通常为当前路径）变化会自动复位——单个页面的错误不应
 * 永久废掉整个应用，刷新之外要有出路。
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { failed: false, resetKey: undefined }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { failed: true }
  }

  static getDerivedStateFromProps(
    props: ErrorBoundaryProps,
    state: ErrorBoundaryState
  ): Partial<ErrorBoundaryState> | null {
    if (props.resetKey !== state.resetKey) {
      return { resetKey: props.resetKey, failed: false }
    }
    return null
  }

  render() {
    if (!this.state.failed) {
      return this.props.children
    }
    if (this.props.fallback) {
      return this.props.fallback
    }
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-md text-sm text-pretty text-muted-foreground">
          {i18n.t("errors.pageLoadFailed")}
        </p>
        <button
          type="button"
          className="rounded-lg border border-input bg-transparent px-3 py-1.5 text-sm transition-colors hover:bg-input/50"
          onClick={() => window.location.reload()}
        >
          {i18n.t("common.refresh")}
        </button>
      </div>
    )
  }
}
