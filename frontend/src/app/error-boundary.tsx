import { Component, type ReactNode } from "react"

import i18n from "@/i18n"

type ErrorBoundaryProps = { children: ReactNode }
type ErrorBoundaryState = { failed: boolean }

/**
 * 全局兜底：懒加载 chunk 加载失败时给出可操作的界面，而不是白屏。
 * 最常见场景是发新版后旧标签页还引用着已被替换的 chunk，刷新即可恢复。
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) {
      return this.props.children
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
