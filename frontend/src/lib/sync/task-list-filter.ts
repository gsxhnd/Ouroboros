import type { SyncOperation, SyncTask } from "@/lib/types"

/** 任务列表的操作筛选：all 表示不筛选。 */
export type TaskOperationFilter = "all" | SyncOperation

/** 任务列表排序：default 保留服务端顺序。 */
export type TaskSort = "default" | "name" | "next_run"

/** 名称、源/目标路径和 remote 都参与搜索，查询不区分大小写。 */
function haystack(task: SyncTask): string {
  return [
    task.name,
    task.source.kind === "remote" ? task.source.remote : "",
    task.source.path ?? "",
    task.target.kind === "remote" ? task.target.remote : "",
    task.target.path ?? "",
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase()
}

export function filterTasks(
  tasks: SyncTask[],
  query: string,
  operation: TaskOperationFilter
): SyncTask[] {
  const needle = query.trim().toLowerCase()
  return tasks.filter((task) => {
    if (operation !== "all" && task.operation !== operation) {
      return false
    }
    return needle === "" || haystack(task).includes(needle)
  })
}

/** next_run 缺失或非法时排到最后，避免无计划任务抢占前面。 */
function nextRunValue(task: SyncTask): number {
  if (!task.next_run) {
    return Number.POSITIVE_INFINITY
  }
  const value = Date.parse(task.next_run)
  return Number.isNaN(value) ? Number.POSITIVE_INFINITY : value
}

export function sortTasks(tasks: SyncTask[], sort: TaskSort): SyncTask[] {
  if (sort === "default") {
    return tasks
  }
  const ordered = [...tasks]
  if (sort === "name") {
    ordered.sort((a, b) => a.name.localeCompare(b.name))
  } else {
    ordered.sort((a, b) => nextRunValue(a) - nextRunValue(b))
  }
  return ordered
}
