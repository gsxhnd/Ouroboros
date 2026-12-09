import type { JobLocator, SyncTask, TaskEndpoint } from "@/lib/types"

/** 同步任务端点的可读显示：remote 形如 name:path，本地为绝对路径。 */
export function endpointLabel(endpoint: TaskEndpoint): string {
  return endpoint.kind === "remote"
    ? `${endpoint.remote}:${endpoint.path ?? ""}`
    : (endpoint.path ?? "")
}

/** 单向同步的操作徽标文案。 */
export function operationLabel(
  task: Pick<SyncTask, "operation"> | { operation: string },
  t: (key: string) => string
): string {
  switch (task.operation) {
    case "bisync":
      return t("sync.opBisync")
    case "copy":
      return t("sync.opCopy")
    case "move":
      return t("sync.opMove")
    default:
      return t("sync.opSync")
  }
}

/** 两位数补零：分钟 / 小时显示用。 */
function pad2(value: number): string {
  return String(value).padStart(2, "0")
}

/** 单次计划时刻的显示：本地时区 YYYY-MM-DD HH:mm；非法时原样展示。 */
function formatOnceAt(at: string | undefined): string {
  if (!at) {
    return ""
  }
  const parsed = new Date(at)
  if (Number.isNaN(parsed.getTime())) {
    return at
  }
  return [
    `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`,
    `${pad2(parsed.getHours())}:${pad2(parsed.getMinutes())}`,
  ].join(" ")
}

/** 计划徽标文案：手动 / 预设（含时间细节）/ cron。
 * 时间细节缺失时回退到历史默认值，与后端 CronExpression 的展开一致。 */
export function scheduleLabel(
  task: Pick<SyncTask, "schedule">,
  t: (key: string) => string
): string {
  const schedule = task.schedule
  if (!schedule?.enabled) {
    return t("sync.scheduleManual")
  }
  if (schedule.mode === "cron") {
    return `${t("sync.scheduleCron")} · ${schedule.cron ?? ""}`
  }
  const second = schedule.second ?? 0
  const minute = pad2(schedule.minute ?? 0)
  // 秒为 0（绝大多数场景）时省略，保持徽标紧凑。
  const time =
    `${pad2(schedule.hour ?? 0)}:${minute}` +
    (second > 0 ? `:${pad2(second)}` : "")
  if (schedule.mode === "once") {
    return t("sync.scheduleOnceAt").replace("{at}", formatOnceAt(schedule.at))
  }
  switch (schedule.preset) {
    case "hourly":
      return t("sync.scheduleHourlyAt").replace("{minute}", minute)
    case "weekly":
      return t("sync.scheduleWeeklyAt")
        .replace("{weekday}", t(`sync.weekday${schedule.weekday ?? 0}`))
        .replace("{time}", time)
    case "monthly":
      return t("sync.scheduleMonthlyAt")
        .replace("{day}", String(schedule.month_day ?? 1))
        .replace("{time}", time)
    default:
      return t("sync.scheduleDailyAt").replace("{time}", time)
  }
}

/** 最近一次执行是否属于失败类终态；cancelled 是主动停止，不算失败。 */
const FAILURE_STATUSES = new Set([
  "failed",
  "partial_failed",
  "expired",
  "interrupted",
])

export function isFailureStatus(status: string | null | undefined): boolean {
  return status ? FAILURE_STATUSES.has(status) : false
}

/** 双向同步是否需要先执行 resync 初始化。 */
export function bisyncNeedsResync(
  task: Pick<SyncTask, "operation" | "last_result">
): boolean {
  return task.operation === "bisync" && task.last_result?.status !== "succeeded"
}

/** 执行记录的触发来源文案：手动 / 计划。 */
export function triggerLabel(
  trigger: string | null | undefined,
  t: (key: string) => string
): string {
  return trigger === "scheduled"
    ? t("sync.triggerScheduled")
    : t("sync.triggerManual")
}

/** rclone 传输条目的动作文案；checking 不属于变更，返回 null。 */
export function transferActionLabel(
  what: string | undefined,
  t: (key: string) => string
): string | null {
  switch (what) {
    case "transferring":
    case "copying":
      return t("sync.changeTransfer")
    case "moving":
      return t("sync.changeMove")
    case "deleting":
      return t("sync.changeDelete")
    case "renaming":
      return t("sync.changeRename")
    case "updating":
      return t("sync.changeUpdate")
    case "checking":
      return null
    default:
      return what ?? null
  }
}

/** 任务快照端点的可读显示，与后端 Locator.Display() 一致。 */
export function locatorLabel(locator: JobLocator): string {
  if (locator.kind === "remote") {
    return `${locator.fs.replace(/:$/, "")}:${locator.remote}`
  }
  return locator.remote ? `${locator.fs}/${locator.remote}` : locator.fs
}
