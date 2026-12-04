import { cn } from "cn"

import { Skeleton } from "@/components/ui/skeleton"
import { Card, CardContent, CardFooter } from "@/components/ui/card"

/**
 * 各页列表的骨架占位：形状和真实内容同构（卡片、堆叠行、执行记录、
 * 文件表、概览统计），数据到达前布局不跳。每个组件带 role="status"
 * 和视觉隐藏的 label，读屏用户能听到加载状态；骨架块本身
 * aria-hidden，不产生噪音。
 */

/** 视觉隐藏的加载说明，配合 role="status" 提供给读屏。 */
function StatusLabel({ label }: { label: string }) {
  return <span className="sr-only">{label}</span>
}

/** 等同一个 Badge 的灰面。 */
function BadgeSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn("h-5 rounded-4xl", className)} />
}

/** 任务 / 挂载卡片形状：标题行、端点行、元信息行和底部按钮区。 */
function InteractiveCardSkeleton() {
  return (
    <Card className="gap-0!" aria-hidden>
      <CardContent className="flex flex-col gap-3 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-4 w-28" />
          <BadgeSkeleton className="w-16" />
          <BadgeSkeleton className="w-12" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-3 w-3 shrink-0 rounded-full" />
          <Skeleton className="h-3.5 w-1/4" />
        </div>
        <div className="flex items-center gap-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 w-28" />
        </div>
      </CardContent>
      <CardFooter>
        <Skeleton className="h-7 w-20" />
        <Skeleton className="ms-2 h-7 w-16" />
        <span className="ms-auto flex items-center gap-1">
          <Skeleton className="size-7 rounded-md" />
          <Skeleton className="size-7 rounded-md" />
          <Skeleton className="size-7 rounded-md" />
        </span>
      </CardFooter>
    </Card>
  )
}

/** 任务页 / 挂载页列表加载占位。 */
export function CardListSkeleton({
  label,
  rows = 3,
  className,
}: {
  label: string
  rows?: number
  className?: string
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={cn("flex flex-col gap-3", className)}
    >
      <StatusLabel label={label} />
      {Array.from({ length: rows }, (_, index) => (
        <InteractiveCardSkeleton key={index} />
      ))}
    </div>
  )
}

/** 存储页堆叠行形状：图标、两行文字和右侧操作按钮。 */
function StackedRowSkeleton() {
  return (
    <div className="flex items-center gap-3 px-4 py-3" aria-hidden>
      <Skeleton className="size-4 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-32" />
          <BadgeSkeleton className="w-14" />
        </div>
        <Skeleton className="h-3 w-48" />
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Skeleton className="size-7 rounded-md" />
        <Skeleton className="size-7 rounded-md" />
      </div>
    </div>
  )
}

/** 存储页两个列表共用的加载占位（一张 StackedList 卡片）。 */
export function StackedListSkeleton({
  label,
  rows = 4,
}: {
  label: string
  rows?: number
}) {
  return (
    <Card className="py-0" role="status" aria-busy="true">
      <StatusLabel label={label} />
      <CardContent className="divide-y p-0">
        {Array.from({ length: rows }, (_, index) => (
          <StackedRowSkeleton key={index} />
        ))}
      </CardContent>
    </Card>
  )
}

/** 执行记录行形状：状态、徽标、时间与统计横排在一行。 */
function RunRowSkeleton() {
  return (
    <Card className="py-0" aria-hidden>
      <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <Skeleton className="h-5 w-16 rounded-4xl" />
        <BadgeSkeleton className="w-14" />
        <BadgeSkeleton className="w-16" />
        <Skeleton className="h-3.5 w-36" />
        <Skeleton className="h-3.5 w-12" />
        <Skeleton className="ms-auto h-3.5 w-3 rounded-full" />
      </CardContent>
    </Card>
  )
}

/** 任务详情执行记录加载占位。 */
export function RunListSkeleton({
  label,
  rows = 4,
}: {
  label: string
  rows?: number
}) {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-3">
      <StatusLabel label={label} />
      {Array.from({ length: rows }, (_, index) => (
        <RunRowSkeleton key={index} />
      ))}
    </div>
  )
}

/** 文件表加载占位：列宽和真实表格一致（名称自适应，大小 / 时间 / 操作定宽）。 */
export function FileTableSkeleton({
  label,
  rows = 8,
}: {
  label: string
  rows?: number
}) {
  return (
    <div role="status" aria-busy="true" className="overflow-x-auto">
      <StatusLabel label={label} />
      <div className="w-full min-w-[40rem] table-fixed text-sm" aria-hidden>
        {Array.from({ length: rows }, (_, index) => (
          <div
            key={index}
            className="flex items-center gap-3 border-b px-3 py-2 last:border-b-0"
          >
            <Skeleton className="size-4 shrink-0" />
            <Skeleton className="h-3.5 min-w-0 flex-1" />
            <Skeleton className="h-3.5 w-14 shrink-0" />
            <Skeleton className="h-3.5 w-32 shrink-0" />
            <span className="flex w-40 shrink-0 justify-end gap-1">
              <Skeleton className="size-7 rounded-md" />
              <Skeleton className="size-7 rounded-md" />
              <Skeleton className="size-7 rounded-md" />
              <Skeleton className="size-7 rounded-md" />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * 概览「脉搏」卡加载占位：和真实卡片同构（标题区、三格统计、环形图），
 * 数据到达时卡片直接被替换，概览页不再先空一截再突然长出内容。
 */
export function PulseSkeleton({ label }: { label: string }) {
  return (
    <Card role="status" aria-busy="true">
      <StatusLabel label={label} />
      <div aria-hidden className="flex flex-col gap-1 px-4 pb-4">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-3.5 w-64" />
      </div>
      <CardContent className="flex flex-col gap-5">
        <div className="grid grid-cols-3 gap-3" aria-hidden>
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="rounded-lg bg-muted/50 px-3 py-2.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="mt-1.5 h-7 w-12" />
            </div>
          ))}
        </div>
        <div
          className="flex flex-col items-center gap-4 sm:flex-row"
          aria-hidden
        >
          <Skeleton className="size-36 shrink-0 rounded-full" />
          <div className="flex w-full min-w-0 flex-col gap-1.5">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex items-center gap-2">
                <Skeleton className="size-2 shrink-0 rounded-full" />
                <Skeleton className="h-3.5 w-20" />
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
