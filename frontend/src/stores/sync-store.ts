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

  const commit = (
    request: () => Promise<{ task: SyncTask; revision?: number }>
  ): Promise<SyncTask | null> => {
    let result: SyncTask | null = null
    const run = async (): Promise<void> => {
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
    const promise = queue.then(run, run).then(() => result)
    queue = promise.then(
      () => undefined,
      () => undefined
    )
    return promise
  }

  return {
    revision: 0,
    tasks: [],
    loaded: false,
    error: null,
    jobs: [],

    load: async () => {
      try {
        const data = await callQuiet<{ tasks: SyncTask[]; revision: number }>(
          "/api/sync/tasks"
        )
        set({
          tasks: [...data.tasks].sort((a, b) => a.name.localeCompare(b.name)),
          revision: data.revision,
          loaded: true,
          error: null,
        })
      } catch (cause) {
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

    deleteTask: async (id) => {
      await call<{ revision: number }>(
        `/api/sync/tasks/${encodeURIComponent(id)}?revision=${get().revision}`,
        { method: "DELETE" }
      )
      await get().load()
    },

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
        set({ jobs: [] })
      }
    },
  }
})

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
          void useRunsStore.getState().loadLatest()
          void useSyncStore.getState().load()
        }
      } else {
        void useSyncStore.getState().loadJobs()
      }
    },
    undefined,
    () => void useSyncStore.getState().loadJobs()
  )
}
