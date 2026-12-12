import { create } from "zustand"

import i18n from "@/i18n"
import { call, callQuiet } from "@/lib/http/client"
import { openEventSource, parseEventPayload } from "@/lib/http/sse"
import type {
  JobSnapshot,
  SyncFilters,
  SyncTask,
  TaskEndpoint,
} from "@/lib/types"
import { useRunsStore } from "@/stores/runs-store"

export type SyncTaskInput = {
  name: string
  source: TaskEndpoint
  target: TaskEndpoint
  operation: "copy" | "move" | "sync" | "bisync"
  bw_limit?: string
  max_transfer?: string
  filters?: SyncFilters | null
  checksum?: boolean
  schedule: {
    mode: string
    preset?: string
    cron?: string
    timezone: string
    enabled: boolean
  }
  enabled: boolean
}

type SyncState = {
  revision: number
  tasks: SyncTask[]
  loaded: boolean
  error: string | null
  jobs: JobSnapshot[]
  load: () => Promise<void>
  createTask: (input: SyncTaskInput) => Promise<SyncTask | null>
  patchTask: (
    id: string,
    values: Partial<SyncTaskInput>
  ) => Promise<SyncTask | null>
  deleteTask: (id: string) => Promise<void>
  runTask: (
    id: string,
    options?: { resync?: boolean; dryRun?: boolean }
  ) => Promise<void>
  stopJob: (id: string) => Promise<void>
  loadJobs: () => Promise<void>
}

export const TERMINAL_JOB_STATUSES = new Set([
  "succeeded",
  "failed",
  "partial_failed",
  "cancelled",
  "expired",
])

function upsertJob(list: JobSnapshot[], next: JobSnapshot): JobSnapshot[] {
  const index = list.findIndex((job) => job.id === next.id)
  if (index === -1) {
    return [next, ...list]
  }
  const copy = list.slice()
  copy[index] = next
  return copy
}

/**
 * 同步任务的服务端快照。写操作按 revision 串行提交，
 * 冲突或失败时回拉服务端最新快照。
 */
export const useSyncStore = create<SyncState>()((set, get) => {
  // 服务端按 revision 严格比较，写操作必须串行，否则连续提交会互相冲突。
  let queue: Promise<void> = Promise.resolve()
  // 读请求的代数与写代数：load 发起时记录两者，返回时有任何更新的 load
  // 或写操作发生就丢弃这份快照，避免旧快照把刚写入的数据覆盖回去。
  let loadSeq = 0
  let writeEpoch = 0

  const enqueue = (run: () => Promise<void>): Promise<void> => {
    const result = queue.then(run, run)
    // queue 本身永不 reject：失败的结果只交给调用方，后续排队的任务与
    // stale() 里的回拉不受影响（否则会产生无人处理的 rejection）。
    queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  const commit = (
    request: () => Promise<{ task: SyncTask; revision?: number }>
  ): Promise<SyncTask | null> => {
    let result: SyncTask | null = null
    const run = async (): Promise<void> => {
      writeEpoch++
      try {
        const response = await request()
        result = response.task
        set((state) => {
          const tasks = state.tasks.some((task) => task.id === response.task.id)
            ? state.tasks.map((task) =>
                task.id === response.task.id ? response.task : task
              )
            : [...state.tasks, response.task]
          return {
            tasks: [...tasks].sort((a, b) => a.name.localeCompare(b.name)),
            revision: response.revision ?? state.revision,
            loaded: true,
            error: null,
          }
        })
      } catch {
        // call() 已经弹出错误提示；回滚到服务端最新快照。
        await get().load()
      }
    }
    return enqueue(run).then(() => result)
  }

  return {
    revision: 0,
    tasks: [],
    loaded: false,
    error: null,
    jobs: [],

    load: async () => {
      const seq = ++loadSeq
      const epoch = writeEpoch
      // 读的在途期间发生了写操作：这份快照必然落后于刚写入的数据，丢弃；
      // 但要等写队列排空后回拉一次，否则列表会停在写操作之前的旧状态。
      const stale = () => {
        if (seq === loadSeq && epoch === writeEpoch) {
          return false
        }
        if (epoch !== writeEpoch) {
          void queue.then(() => get().load())
        }
        return true
      }
      try {
        const data = await callQuiet<{ tasks: SyncTask[]; revision: number }>(
          "/api/sync/tasks"
        )
        if (stale()) {
          return
        }
        set({
          tasks: [...data.tasks].sort((a, b) => a.name.localeCompare(b.name)),
          revision: data.revision,
          loaded: true,
          error: null,
        })
      } catch (cause) {
        if (seq !== loadSeq || epoch !== writeEpoch) {
          return
        }
        set({
          loaded: true,
          error:
            cause instanceof Error
              ? cause.message
              : i18n.t("errors.loadFailed"),
        })
      }
    },

    createTask: (input) => {
      return commit(() =>
        call<{ task: SyncTask }>("/api/sync/tasks", {
          method: "POST",
          body: { revision: get().revision, ...input },
        })
      )
    },

    patchTask: (id, values) => {
      return commit(() =>
        call<{ task: SyncTask }>(`/api/sync/tasks/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: { revision: get().revision, ...values },
        })
      )
    },

    deleteTask: (id) =>
      // 与 commit 共用同一条串行队列：绕过队列直接 DELETE 会读到在途
      // 写操作之前的 revision，必然 409；失败时回拉并把错误交还调用方。
      enqueue(async () => {
        writeEpoch++
        try {
          await call<{ revision: number }>(
            `/api/sync/tasks/${encodeURIComponent(id)}?revision=${get().revision}`,
            { method: "DELETE" }
          )
        } catch (cause) {
          await get().load()
          throw cause
        }
        await get().load()
      }),

    runTask: async (id, options) => {
      const snapshot = await call<JobSnapshot>(
        `/api/sync/tasks/${encodeURIComponent(id)}/run`,
        {
          method: "POST",
          body: {
            resync: options?.resync === true,
            dry_run: options?.dryRun === true,
          },
        }
      )
      set({ jobs: upsertJob(get().jobs, snapshot) })
    },

    stopJob: async (id) => {
      await call(`/api/sync/jobs/${encodeURIComponent(id)}/stop`, {
        method: "POST",
        body: {},
      })
      await get().loadJobs()
    },

    loadJobs: async () => {
      try {
        const data = await callQuiet<{ jobs: JobSnapshot[] }>("/api/sync/jobs")
        set({ jobs: data.jobs })
      } catch {
        // 拉取失败不等于“没有任务”：清空会让一次网络抖动把运行中的任务
        // 从界面上抹掉，用户据此重复启动。保留上一份快照。
      }
    },
  }
})

// 终态事件常成批到达（调度器停掉 N 个任务时一次落定 N 个）：每个事件都
// 触发一次 load/loadLatest 会放大与用户写操作的乱序窗口，也给服务端无谓
// 压力。合并成一次延迟回拉。
let refreshTimer: ReturnType<typeof setTimeout> | null = null
function scheduleSnapshotRefresh() {
  if (refreshTimer !== null) {
    return
  }
  refreshTimer = setTimeout(() => {
    refreshTimer = null
    void useRunsStore.getState().loadLatest()
    void useSyncStore.getState().load()
  }, 300)
}

/** 订阅同步任务的 SSE 事件，返回取消订阅函数。 */
export function subscribeSyncJobs(): () => void {
  const store = useSyncStore.getState()
  void store.loadJobs()
  return openEventSource(
    "/api/sync/jobs/events",
    (_name, raw) => {
      const snapshot = parseEventPayload<JobSnapshot>(raw)
      if (snapshot) {
        useSyncStore.setState({
          jobs: upsertJob(useSyncStore.getState().jobs, snapshot),
        })
        // 一次运行落定后刷新“每任务最近一次执行”，任务卡片的概览随之更新。
        // 同时回拉任务文档：last_result、单次计划触发后的 schedule/next_run
        // 都在服务端收尾时发生变化，不刷新会一直显示旧状态。
        if (TERMINAL_JOB_STATUSES.has(snapshot.status)) {
          scheduleSnapshotRefresh()
        }
      } else {
        void useSyncStore.getState().loadJobs()
      }
    },
    undefined,
    // 首次连接由上面的 loadJobs 负责；重连时补齐断连期间错过的终态。
    (reconnected) => {
      if (reconnected) {
        void useSyncStore.getState().loadJobs()
      }
    }
  )
}
