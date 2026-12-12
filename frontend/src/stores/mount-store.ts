import { create } from "zustand"

import { endpointLabel } from "@/lib/sync/labels"
import i18n from "@/i18n"
import { call, callQuiet } from "@/lib/http/client"
import { openEventSource, parseEventPayload } from "@/lib/http/sse"
import type { MountSnapshot, MountTask, TaskEndpoint } from "@/lib/types"

export type MountInput = {
  name: string
  source: TaskEndpoint
  target: TaskEndpoint
  vfs_cache_mode?: string
}

type MountState = {
  revision: number
  mounts: MountTask[]
  snapshots: MountSnapshot[]
  loaded: boolean
  error: string | null
  load: () => Promise<void>
  loadSnapshots: () => Promise<void>
  createMount: (input: MountInput) => Promise<MountTask | null>
  updateMount: (id: string, input: MountInput) => Promise<MountTask | null>
  deleteMount: (id: string) => Promise<void>
  startMount: (id: string) => Promise<MountSnapshot>
  stopMount: (id: string) => Promise<MountSnapshot>
}

function sortKey(mount: MountTask): string {
  return mount.name.trim() || endpointLabel(mount.target)
}

function upsertSnapshot(
  list: MountSnapshot[],
  next: MountSnapshot
): MountSnapshot[] {
  const index = list.findIndex((item) => item.edge_id === next.edge_id)
  if (index === -1) {
    return [...list, next]
  }
  const copy = list.slice()
  copy[index] = next
  return copy
}

/**
 * 挂载规则的服务端快照。写操作按 revision 串行提交，
 * 冲突或失败时回拉服务端最新列表。运行状态另走快照 + SSE。
 */
export const useMountStore = create<MountState>()((set, get) => {
  let queue: Promise<void> = Promise.resolve()
  // 读请求的代数与写代数：load 返回时若有更新的 load 或写操作发生，
  // 丢弃这份快照，避免旧数据覆盖刚写入的内容。
  let loadSeq = 0
  let writeEpoch = 0

  const enqueue = (run: () => Promise<void>): Promise<void> => {
    const result = queue.then(run, run)
    // queue 本身永不 reject：失败的结果只交给调用方。
    queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  const commit = (
    request: () => Promise<{ task: MountTask; revision?: number }>
  ): Promise<MountTask | null> => {
    let result: MountTask | null = null
    const run = async (): Promise<void> => {
      writeEpoch++
      try {
        const response = await request()
        result = response.task
        set((state) => {
          const mounts = state.mounts.some(
            (item) => item.id === response.task.id
          )
            ? state.mounts.map((item) =>
                item.id === response.task.id ? response.task : item
              )
            : [...state.mounts, response.task]
          return {
            mounts: [...mounts].sort((a, b) =>
              sortKey(a).localeCompare(sortKey(b))
            ),
            revision: response.revision ?? state.revision,
            loaded: true,
            error: null,
          }
        })
      } catch {
        await get().load()
      }
    }
    return enqueue(run).then(() => result)
  }

  return {
    revision: 0,
    mounts: [],
    snapshots: [],
    loaded: false,
    error: null,

    load: async () => {
      const seq = ++loadSeq
      const epoch = writeEpoch
      const stale = () => {
        if (seq === loadSeq && epoch === writeEpoch) {
          return false
        }
        if (epoch !== writeEpoch) {
          // 写操作在这次读的在途期间发生：丢弃落后快照，等队列排空回拉。
          void queue.then(() => get().load())
        }
        return true
      }
      try {
        const data = await callQuiet<{ tasks: MountTask[]; revision: number }>(
          "/api/mounts/tasks"
        )
        if (stale()) {
          return
        }
        set({
          mounts: [...data.tasks].sort((a, b) =>
            sortKey(a).localeCompare(sortKey(b))
          ),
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

    loadSnapshots: async () => {
      try {
        const data = await callQuiet<{ mounts: MountSnapshot[] }>("/api/mounts")
        set({ snapshots: data.mounts })
      } catch {
        // 拉取失败不等于“全部未挂载”：保留上一份快照，避免瞬时故障显示
        // 假的空状态。
      }
    },

    createMount: (input) => {
      return commit(() =>
        call<{ task: MountTask; revision: number }>("/api/mounts/tasks", {
          method: "POST",
          body: { revision: get().revision, ...input },
        })
      )
    },

    updateMount: (id, input) => {
      return commit(() =>
        call<{ task: MountTask; revision: number }>(
          `/api/mounts/tasks/${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            body: { revision: get().revision, ...input },
          }
        )
      )
    },

    deleteMount: (id) =>
      // 与 commit 共用同一条串行队列，避免读到在途写操作之前的 revision。
      enqueue(async () => {
        writeEpoch++
        try {
          await call(
            `/api/mounts/tasks/${encodeURIComponent(id)}?revision=${get().revision}`,
            { method: "DELETE" }
          )
        } catch (cause) {
          await get().load()
          throw cause
        }
        await get().load()
      }),

    startMount: async (id) => {
      const snapshot = await call<MountSnapshot>(
        `/api/mounts/${encodeURIComponent(id)}/start`,
        { method: "POST", body: {} }
      )
      set({ snapshots: upsertSnapshot(get().snapshots, snapshot) })
      return snapshot
    },

    stopMount: async (id) => {
      const snapshot = await call<MountSnapshot>(
        `/api/mounts/${encodeURIComponent(id)}/stop`,
        { method: "POST", body: {} }
      )
      set({ snapshots: upsertSnapshot(get().snapshots, snapshot) })
      return snapshot
    },
  }
})

/** 订阅挂载状态 SSE，返回取消订阅函数。 */
export function subscribeMounts(): () => void {
  void useMountStore.getState().loadSnapshots()
  return openEventSource(
    "/api/mounts/events",
    (_name, raw) => {
      const snapshot = parseEventPayload<MountSnapshot>(raw)
      if (snapshot) {
        useMountStore.setState({
          snapshots: upsertSnapshot(
            useMountStore.getState().snapshots,
            snapshot
          ),
        })
      } else {
        void useMountStore.getState().loadSnapshots()
      }
    },
    undefined,
    // 首次连接由上面的 loadSnapshots 负责；重连时回拉断连期间的变化。
    (reconnected) => {
      if (reconnected) {
        void useMountStore.getState().loadSnapshots()
      }
    }
  )
}
