import { isLocalPath } from "../paths.ts"
import type { SyncTask, SyncTuning, TaskEndpoint } from "@/lib/types"

export type SchedulePreset =
  | "manual"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly"

/** 用户本地时区；后端 schedule 支持任意 IANA 时区，不必硬编码 UTC。 */
const LOCAL_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"

/** 把面板上的计划预设转成后端 schedule 结构。 */
export function scheduleFor(preset: SchedulePreset) {
  return {
    mode: "preset",
    preset: preset === "manual" ? "daily" : preset,
    timezone: LOCAL_TIMEZONE,
    enabled: preset !== "manual",
  }
}

export type Mode = "one_way" | "two_way"
export type OneWayOperation = "copy" | "move" | "sync"
export type ScheduleChoice = SchedulePreset | "once" | "cron"

export type EndpointValue = {
  kind: "local" | "remote"
  path: string
  remote: string
}

export type FormState = {
  name: string
  source: EndpointValue
  target: EndpointValue
  mode: Mode
  operation: OneWayOperation
  bwLimit: string
  maxTransfer: string
  includeText: string
  excludeText: string
  minSize: string
  maxSize: string
  checksum: boolean
  transfers: string
  checkers: string
  maxDelete: string
  sizeOnly: boolean
  noTraverse: boolean
  ignoreExisting: boolean
  immutable: boolean
  /** 「高级选项」折叠区是否展开：不入后端，纯表单状态。 */
  advancedOpen: boolean
  schedule: ScheduleChoice
  /** 秒（hourly/daily/weekly/monthly），0-59。 */
  scheduleSecond: string
  /** 每小时的第几分钟（hourly 与 daily/weekly/monthly 共用）。 */
  scheduleMinute: string
  /** 几点（daily/weekly/monthly），0-23。 */
  scheduleHour: string
  /** 每周的星期几（weekly），0=周日。 */
  scheduleWeekday: string
  /** 每月的几号（monthly），1-28。 */
  scheduleMonthDay: string
  /** 单次执行的日期（once），YYYY-MM-DD。 */
  scheduleDate: string
  cron: string
  enabled: boolean
}

const emptyEndpoint: EndpointValue = {
  kind: "local",
  path: "",
  remote: "",
}

/** 把多行文本框的内容切成过滤器数组：按行拆分、去空白行、去重。 */
export function linesToPatterns(text: string): string[] {
  const seen = new Set<string>()
  const patterns: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === "" || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    patterns.push(trimmed)
  }
  return patterns
}

/** 过滤器数组转回多行文本（每行一条）。 */
export function patternsToLines(patterns: string[] | undefined): string {
  return (patterns ?? []).join("\n")
}

/** 表单里的过滤器字段组装成后端 payload；全部为空时返回 null。 */
export function filtersPayload(form: {
  includeText: string
  excludeText: string
  minSize: string
  maxSize: string
}): SyncTask["filters"] {
  const include = linesToPatterns(form.includeText)
  const exclude = linesToPatterns(form.excludeText)
  const minSize = form.minSize.trim()
  const maxSize = form.maxSize.trim()
  if (
    include.length === 0 &&
    exclude.length === 0 &&
    minSize === "" &&
    maxSize === ""
  ) {
    return null
  }
  return {
    include: include.length > 0 ? include : undefined,
    exclude: exclude.length > 0 ? exclude : undefined,
    min_size: minSize === "" ? undefined : minSize,
    max_size: maxSize === "" ? undefined : maxSize,
  }
}

/** 把数字文本框转成可选数字：空串或非正整数视为未设置。 */
function parseOptionalCount(value: string): number | undefined {
  const trimmed = value.trim()
  if (!/^[1-9][0-9]*$/.test(trimmed)) {
    return undefined
  }
  return Number(trimmed)
}

/** 表单里的运行参数组装成后端 payload；全部为默认时返回 null。 */
export function tuningPayload(form: {
  transfers: string
  checkers: string
  maxDelete: string
  sizeOnly: boolean
  noTraverse: boolean
  ignoreExisting: boolean
  immutable: boolean
}): SyncTuning | null {
  const tuning: SyncTuning = {
    transfers: parseOptionalCount(form.transfers),
    checkers: parseOptionalCount(form.checkers),
    max_delete: parseOptionalCount(form.maxDelete),
    size_only: form.sizeOnly,
    no_traverse: form.noTraverse,
    ignore_existing: form.ignoreExisting,
    immutable: form.immutable,
  }
  if (
    tuning.transfers === undefined &&
    tuning.checkers === undefined &&
    tuning.max_delete === undefined &&
    !tuning.size_only &&
    !tuning.no_traverse &&
    !tuning.ignore_existing &&
    !tuning.immutable
  ) {
    return null
  }
  return tuning
}

export function initialFormFor(task: SyncTask | null): FormState {
  if (!task) {
    return {
      name: "",
      source: { ...emptyEndpoint },
      target: { ...emptyEndpoint },
      mode: "one_way",
      operation: "sync",
      bwLimit: "",
      maxTransfer: "",
      includeText: "",
      excludeText: "",
      minSize: "",
      maxSize: "",
      checksum: false,
      transfers: "",
      checkers: "",
      maxDelete: "",
      sizeOnly: false,
      noTraverse: false,
      ignoreExisting: false,
      immutable: false,
      advancedOpen: false,
      schedule: "manual",
      scheduleSecond: "0",
      scheduleMinute: "0",
      scheduleHour: "0",
      scheduleWeekday: "0",
      scheduleMonthDay: "1",
      scheduleDate: "",
      cron: "",
      enabled: true,
    }
  }
  const schedule = task.schedule
  const onceTime =
    schedule?.mode === "once" ? onceAtLocalTime(schedule.at) : null
  const choice: ScheduleChoice = !schedule?.enabled
    ? "manual"
    : schedule.mode === "once"
      ? "once"
      : schedule.mode === "cron"
        ? "cron"
        : ((schedule.preset as SchedulePreset) ?? "daily")
  return {
    name: task.name,
    source: endpointToValue(task.source),
    target: endpointToValue(task.target),
    mode: task.operation === "bisync" ? "two_way" : "one_way",
    operation: (task.operation === "bisync"
      ? "sync"
      : task.operation) as OneWayOperation,
    bwLimit: task.bw_limit ?? "",
    maxTransfer: task.max_transfer ?? "",
    includeText: patternsToLines(task.filters?.include),
    excludeText: patternsToLines(task.filters?.exclude),
    minSize: task.filters?.min_size ?? "",
    maxSize: task.filters?.max_size ?? "",
    checksum: task.checksum ?? false,
    transfers: task.tuning?.transfers ? String(task.tuning.transfers) : "",
    checkers: task.tuning?.checkers ? String(task.tuning.checkers) : "",
    maxDelete: task.tuning?.max_delete ? String(task.tuning.max_delete) : "",
    sizeOnly: task.tuning?.size_only ?? false,
    noTraverse: task.tuning?.no_traverse ?? false,
    ignoreExisting: task.tuning?.ignore_existing ?? false,
    immutable: task.tuning?.immutable ?? false,
    advancedOpen: false,
    schedule: choice,
    scheduleSecond: String(schedule?.second ?? 0),
    scheduleMinute: String(schedule?.minute ?? onceTime?.minute ?? 0),
    scheduleHour: String(schedule?.hour ?? onceTime?.hour ?? 0),
    scheduleWeekday: String(schedule?.weekday ?? 0),
    scheduleMonthDay: String(schedule?.month_day ?? 1),
    scheduleDate: onceAtLocalDate(schedule?.at),
    cron: schedule?.cron ?? "",
    enabled: task.enabled,
  }
}

function endpointToValue(endpoint: TaskEndpoint | undefined): EndpointValue {
  if (!endpoint) {
    return { ...emptyEndpoint }
  }
  return {
    kind: endpoint.kind,
    path: endpoint.path ?? "",
    remote: endpoint.remote ?? "",
  }
}

export function valueToEndpoint(value: EndpointValue): TaskEndpoint {
  return value.kind === "remote"
    ? { kind: "remote", remote: value.remote, path: value.path }
    : { kind: "local", path: value.path }
}

/** pad2: 0-59/0-23 的两位数显示，例如 7 -> "07"。 */
function pad2(value: number): string {
  return String(value).padStart(2, "0")
}

/** once 的 at（RFC3339）转本地日期输入值（YYYY-MM-DD）；非法返回空串。 */
function onceAtLocalDate(at: string | undefined): string {
  if (!at) {
    return ""
  }
  const parsed = new Date(at)
  if (Number.isNaN(parsed.getTime())) {
    return ""
  }
  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`
}

/** once 的 at（RFC3339）转本地时分；非法返回 null。 */
function onceAtLocalTime(
  at: string | undefined
): { hour: number; minute: number } | null {
  if (!at) {
    return null
  }
  const parsed = new Date(at)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }
  return { hour: parsed.getHours(), minute: parsed.getMinutes() }
}

/** 把 once 的日期与时分拼成本地时刻；任一非法返回 null。 */
export function onceAtDate(
  form: Pick<
    ScheduleFormDetail,
    "scheduleDate" | "scheduleHour" | "scheduleMinute"
  >
): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.scheduleDate.trim())) {
    return null
  }
  const parsed = new Date(
    `${form.scheduleDate.trim()}T${pad2(Number(form.scheduleHour))}:${pad2(Number(form.scheduleMinute))}:00`
  )
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** 解析下拉框给出的数字文本；非法时回退为 fallback。 */
function parseScheduleInt(value: string, fallback: number): number {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback
}

export type ScheduleFormDetail = Pick<
  FormState,
  | "schedule"
  | "cron"
  | "scheduleSecond"
  | "scheduleMinute"
  | "scheduleHour"
  | "scheduleWeekday"
  | "scheduleMonthDay"
  | "scheduleDate"
>

export function schedulePayload(form: ScheduleFormDetail): {
  mode: string
  preset?: string
  cron?: string
  at?: string
  second?: number
  minute?: number
  hour?: number
  weekday?: number
  month_day?: number
  timezone: string
  enabled: boolean
} {
  if (form.schedule === "cron") {
    return {
      ...scheduleFor("manual"),
      mode: "cron",
      cron: form.cron.trim(),
      enabled: true,
    }
  }
  if (form.schedule === "manual") {
    return scheduleFor("manual")
  }
  if (form.schedule === "once") {
    const at = onceAtDate(form)
    return {
      ...scheduleFor("manual"),
      mode: "once",
      at: at ? at.toISOString() : undefined,
      enabled: true,
    }
  }
  const base = {
    mode: "preset",
    timezone: LOCAL_TIMEZONE,
    enabled: true,
  }
  const second = parseScheduleInt(form.scheduleSecond, 0)
  const minute = parseScheduleInt(form.scheduleMinute, 0)
  const hour = parseScheduleInt(form.scheduleHour, 0)
  if (form.schedule === "hourly") {
    return { ...base, preset: "hourly", second, minute }
  }
  if (form.schedule === "weekly") {
    return {
      ...base,
      preset: "weekly",
      second,
      minute,
      hour,
      weekday: parseScheduleInt(form.scheduleWeekday, 0),
    }
  }
  if (form.schedule === "monthly") {
    return {
      ...base,
      preset: "monthly",
      second,
      minute,
      hour,
      month_day: parseScheduleInt(form.scheduleMonthDay, 1),
    }
  }
  return { ...base, preset: "daily", second, minute, hour }
}

export function endpointValid(value: EndpointValue): boolean {
  if (value.kind === "local") {
    return isLocalPath(value.path)
  }
  return value.remote.trim() !== "" && !isLocalPath(value.path)
}
