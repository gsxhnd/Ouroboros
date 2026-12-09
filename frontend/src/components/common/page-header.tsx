import type { ReactNode } from "react"

import { cn } from "cn"

/**
 * 统一页头：标题 + 一句话描述 + 右侧操作区。
 * `leading` 放在标题上方（如详情页的返回入口），避免把导航动作混进右侧操作区。
 * 所有路由页面共用，保证排版一致。
 */
export function PageHeader({
  leading,
  title,
  description,
  actions,
}: {
  leading?: ReactNode
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        {leading ? (
          <div className="mb-1.5 flex items-center">{leading}</div>
        ) : null}
        <h1 className="font-heading text-xl leading-tight font-semibold tracking-tight">
          {title}
        </h1>
        {description ? (
          <p className="mt-1 max-w-2xl text-sm text-pretty text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </div>
  )
}

/** 页内分区标题：左侧标题，右侧可选操作。 */
export function SectionHeading({
  title,
  icon,
  actions,
}: {
  title: ReactNode
  icon?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium">
        {icon}
        <span className="truncate">{title}</span>
      </h2>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </div>
  )
}

/**
 * 标准滚动页容器：滚动发生在撑满主区宽度的外层，滚动条贴着窗口右缘；
 * 内容列随主区宽度撑满，侧边栏收起变宽时不再留出大片右侧空白。
 * 全高布局（设置、API 演示）不使用它，各自管理滚动。
 */
export function PageContainer({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn("min-h-0 w-full flex-1 overflow-y-auto", className)}>
      <div className="flex w-full flex-col gap-6 p-4 md:p-6 [&>*]:shrink-0">
        {children}
      </div>
    </div>
  )
}
