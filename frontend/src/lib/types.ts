export type RcloneMode = "spawned" | "attached"

export type RcloneStatus = {
  running: boolean
  mode: RcloneMode | null
  version: string | null
  binary: string
  endpoint?: string | null
  config?: string | null
  os?: string | null
  arch?: string | null
  os_version?: string | null
  go_version?: string | null
  linking?: string | null
  beta?: boolean
  /** 设置已变，但运行中的会话仍在用旧二进制/端点，需要停止后重新启动。 */
  restart_required?: boolean
}

export type SystemInfo = {
  name?: string
  version?: string
  home_dir?: string
  rclone?: RcloneStatus
}

export type RcloneSourceKind = "system" | "managed" | "custom"

/** /api/rclone/scan 返回的候选可执行文件。 */
export type RcloneCandidate = {
  source: RcloneSourceKind
  path: string
  version: string | null
  valid: boolean
  managed: boolean
  error: string | null
}

/** /api/rclone/releases 返回的平台匹配发行版列表。 */
export type RcloneRelease = { version: string; filename: string; url: string }

export type RcloneReleases = { current: string; releases: RcloneRelease[] }

export type RcloneDownloadStatus =
  | "queued"
  | "downloading"
  | "verifying"
  | "extracting"
  | "completed"
  | "failed"
  | "cancelled"

/** 下载任务快照，SSE download 事件与下载接口共用。 */
export type RcloneDownloadSnapshot = {
  id: string
  version: string
  status: RcloneDownloadStatus
  bytes: number
  total_bytes: number | null
  error?: string
}

export type SettingsDocument = {
  schema_version: number
  rclone_source: RcloneSourceKind
  rclone_bin: string | null
  rclone_config: string | null
  rclone_rc_url: string | null
  auto_start: boolean
  workspace_path: string | null
  notifications: {
    enabled: boolean
    url?: string
    on_success?: boolean
  }
  updated_at: string
}

export type SettingsPatchBody = {
  rclone_source?: RcloneSourceKind
  rclone_bin?: string | null
  rclone_config?: string | null
  rclone_rc_url?: string | null
  auto_start?: boolean
  workspace_path?: string | null
  notifications?: {
    enabled: boolean
    url?: string
    on_success?: boolean
  }
}

export type RemoteInfo = { name: string; type?: string }

export type RemoteExample = {
  value: string
  help?: string
  provider?: string
}

export type RemoteOption = {
  name: string
  help: string
  type: string
  required: boolean
  advanced: boolean
  password: boolean
  sensitive: boolean
  exclusive: boolean
  default?: string
  provider?: string
  examples?: RemoteExample[]
}

export type RemoteProvider = {
  name: string
  description: string
  prefix: string
  options: RemoteOption[]
}

export type RemoteDetail = {
  name: string
  type: string
  parameters: Record<string, unknown>
}

export type ListItem = {
  name: string | null
  path: string | null
  size: number | null
  mime_type: string | null
  mod_time: string | null
  is_dir: boolean | null
}

export type FilesResponse = {
  fs: string
  remote: string
  items: ListItem[]
}

export type NodeKind = "local" | "remote"

export type RemoteRef = { name: string; path?: string }

export type StorageNode = {
  id: string
  kind: NodeKind
  label: string
  local_path?: string
  remote?: RemoteRef
  /** 由任务端点自动创建；删除最后一个引用它的任务时会被清理。 */
  auto_created?: boolean
}

export type SyncOperation = "copy" | "move" | "sync" | "bisync"

/** 同步任务的过滤规则，映射 rclone 的 include/exclude/min-size/max-size。 */
export type SyncFilters = {
  include?: string[]
  exclude?: string[]
  min_size?: string
  max_size?: string
}

/** 任务级 rclone 运行参数（RC _config），缺省全部沿用 rclone 默认值。 */
export type SyncTuning = {
  transfers?: number
  checkers?: number
  max_delete?: number
  size_only?: boolean
  no_traverse?: boolean
  ignore_existing?: boolean
  immutable?: boolean
}

export type LastResult = {
  job_id: string
  status: string
  finished_at?: string
  error?: string
}

export type SyncConfig = {
  name?: string
  operation: SyncOperation
  bw_limit?: string
  max_transfer?: string
  filters?: SyncFilters | null
  tuning?: SyncTuning | null
  checksum?: boolean
  enabled: boolean
  schedule?: {
    mode: string
    preset?: string
    cron?: string
    /** preset 时间细节，均可选：second/minute 对 hourly，其余对 daily/weekly/monthly。 */
    second?: number
    minute?: number
    hour?: number
    weekday?: number
    month_day?: number
    /** once 模式的执行时刻（RFC3339 绝对时间）。 */
    at?: string
    timezone: string
    enabled: boolean
  }
  next_run?: string
  last_result?: LastResult
}

export type MountConfig = { name?: string; enabled: boolean }

export type EdgeKind = "sync" | "mount"

export type ConnectionEdge = {
  id: string
  source: string
  target: string
  kind: EdgeKind
  sync?: SyncConfig
  mount?: MountConfig
}

export type WorkspaceDocument = {
  schema_version: number
  revision: number
  nodes: StorageNode[]
  edges: ConnectionEdge[]
  updated_at: string
}

/** 同步任务的端点：本地目录或 remote 内路径。 */
export type TaskEndpoint = {
  kind: "local" | "remote"
  path?: string
  remote?: string
}

/** 同步任务：同步规则的后端只读视图。 */
export type SyncTask = {
  id: string
  name: string
  operation: SyncOperation
  source: TaskEndpoint
  target: TaskEndpoint
  bw_limit?: string
  max_transfer?: string
  filters?: SyncFilters | null
  tuning?: SyncTuning | null
  checksum?: boolean
  schedule?: {
    mode: string
    preset?: string
    cron?: string
    /** preset 时间细节，均可选：second/minute 对 hourly，其余对 daily/weekly/monthly。 */
    second?: number
    minute?: number
    hour?: number
    weekday?: number
    month_day?: number
    /** once 模式的执行时刻（RFC3339 绝对时间）。 */
    at?: string
    timezone: string
    enabled: boolean
  }
  enabled: boolean
  next_run?: string
  last_result?: LastResult
  destructive: boolean
  impact: string
}

export type JobStatus =
  | "queued"
  | "running"
  | "cancelling"
  | "succeeded"
  | "failed"
  | "partial_failed"
  | "cancelled"
  | "expired"

/** 任务快照里的源/目标端点（paths.Locator 的 JSON 形式）。 */
export type JobLocator = {
  kind: "local" | "remote"
  fs: string
  remote: string
}

export type JobProgress = {
  bytes: number
  transfers: number
  deletes: number
  checks: number
  errors: number
  percentage: number
  speed: number
  eta_seconds: number | null
}

/** 一次运行里的单条传输摘要（rclone core/transferred）。普通运行只含失败
 * 条目；预演运行含计划中的传输与删除条目，供展开详情时展示变更清单。 */
export type RunLogEntry = {
  name: string
  what?: string
  error?: string
  size?: number
}

export type JobSnapshot = {
  id: string
  edge_id: string
  operation: string
  status: JobStatus
  destructive: boolean
  trigger?: RunTrigger
  dry_run?: boolean
  source: JobLocator
  target: JobLocator
  impact: string
  progress: JobProgress
  log?: RunLogEntry[]
  /** 预演变更清单不完整（外部 RC 只保留最近 100 条或超过本地上限）。 */
  log_truncated?: boolean
  error?: string
  started_at: string
  finished_at?: string
}

export type RunTrigger = "manual" | "scheduled"

/** 一次执行的最终统计（rclone core/stats 末次快照）。 */
export type SyncRunStats = {
  bytes: number
  transfers: number
  deletes: number
  checks: number
  errors: number
  percentage: number
  speed: number
}

/**
 * 一次同步执行的记录（后端 bbolt 历史库）。
 * interrupted 状态表示服务重启，未能观察到该次运行的结局。
 */
export type SyncRun = {
  id: string
  task_id: string
  operation: string
  trigger: RunTrigger
  status: string
  started_at: string
  finished_at?: string
  error?: string
  source: JobLocator
  target: JobLocator
  stats?: SyncRunStats
  dry_run?: boolean
  log?: RunLogEntry[]
  log_truncated?: boolean
}

export type MountStatus =
  | "starting"
  | "mounted"
  | "stopping"
  | "stopped"
  | "failed"

export type MountSnapshot = {
  edge_id: string
  status: MountStatus
  source: string
  target: string
  exit_code?: number
  error?: string
}

/** 挂载规则：remote 源映射到本地目录。 */
export type MountTask = {
  id: string
  name: string
  source: TaskEndpoint
  target: TaskEndpoint
  /** rclone --vfs-cache-mode 的显式覆盖；空表示平台默认（macOS 为 full）。 */
  vfs_cache_mode?: string
  enabled: boolean
}

export type ApiErrorBody = {
  error?: { code?: string; message?: string; details?: { kind?: string } }
}
