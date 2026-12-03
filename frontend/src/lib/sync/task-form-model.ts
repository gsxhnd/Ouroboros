import { isLocalPath } from "../paths.ts"
import type { SyncTask, SyncTuning, TaskEndpoint } from "@/lib/types"

export type SchedulePreset = "manual" | "hourly" | "daily" | "weekly"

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
export type ScheduleChoice = SchedulePreset | "cron"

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
      cron: "",
      enabled: true,
    }
  }
  const schedule = task.schedule
  const choice: ScheduleChoice = !schedule?.enabled
    ? "manual"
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

export function schedulePayload(
  choice: ScheduleChoice,
  cron: string
): {
  mode: string
  preset?: string
  cron?: string
  timezone: string
  enabled: boolean
} {
  if (choice === "cron") {
    const payload = scheduleFor("manual")
    return { ...payload, mode: "cron", cron: cron.trim(), enabled: true }
  }
  return scheduleFor(choice)
}

export function endpointValid(value: EndpointValue): boolean {
  if (value.kind === "local") {
    return isLocalPath(value.path)
  }
  return value.remote.trim() !== "" && !isLocalPath(value.path)
}
