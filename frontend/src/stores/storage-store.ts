import { create } from "zustand"

import i18n from "@/i18n"
import {
  favoritePathLabel,
  localNodeFavoritePaths,
} from "@/lib/local-paths/favorites"
import { isLocalPath } from "@/lib/paths"
import { call, callQuiet } from "@/lib/http/client"
import type {
  ConnectionEdge,
  RemoteInfo,
  StorageNode,
  SystemInfo,
} from "@/lib/types"

type StorageState = {
  revision: number
  nodes: StorageNode[]
  edges: ConnectionEdge[]
  remotes: RemoteInfo[]
  /** 服务进程用户的家目录；后端无法确定时为 null。 */
  homeDir: string | null
  loaded: boolean
  error: string | null
  load: () => Promise<void>
  createLocal: (input: { label: string; local_path: string }) => Promise<void>
  deleteLocal: (id: string) => Promise<void>
  deleteRemote: (name: string) => Promise<void>
  /** 收藏当前路径：等价于在存储里新建一个本地节点（标签取路径末段）。 */
  addFavoritePath: (path: string) => Promise<boolean>
  /** 取消收藏：删除所有 local_path 相同的本地节点。 */
  removeFavoritePath: (path: string) => Promise<boolean>
}

/**
 * 存储页的服务端快照：本地目录来自 workspace 节点（同步任务按路径复用），
 * remote 来自 rclone 配置。写操作按 revision 串行提交，冲突或失败回拉快照。
 * local-path-field 把本地节点当作“收藏的路径”，家目录来自 /api/system/info。
 */
export const useStorageStore = create<StorageState>()((set, get) => {
  let queue: Promise<void> = Promise.resolve()

  const commit = (request: () => Promise<void>): Promise<void> => {
    const run = async () => {
      try {
        await request()
      } catch (cause) {
        // call() 已经弹出错误提示；回滚到服务端最新快照后把错误交还
        // 调用方——吞掉它会让页面在删除失败时照样弹“已删除”。
        await get().load()
        throw cause
      }
      await get().load()
    }
    queue = queue.then(run, run)
    return queue
  }

  return {
    revision: 0,
    nodes: [],
    edges: [],
    remotes: [],
    homeDir: null,
    loaded: false,
    error: null,

    load: async () => {
      try {
        const [doc, remotesData, info] = await Promise.all([
          callQuiet<{
            revision: number
            nodes: StorageNode[]
            edges: ConnectionEdge[]
          }>("/api/workspace"),
          // 单项失败保留旧值：一次网络抖动不该把 remotes/家目录清空。
          callQuiet<{ remotes: RemoteInfo[] }>("/api/remotes").catch(() => ({
            remotes: get().remotes,
          })),
          callQuiet<SystemInfo>("/api/system/info").catch(() => null),
        ])
        set({
          revision: doc.revision,
          nodes: doc.nodes,
          edges: doc.edges,
          remotes: remotesData.remotes,
          homeDir: info === null ? get().homeDir : (info.home_dir ?? null),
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

    createLocal: (input) => {
      return commit(async () => {
        await call("/api/workspace/nodes", {
          method: "POST",
          body: {
            revision: get().revision,
            kind: "local",
            label: input.label,
            local_path: input.local_path,
          },
        })
      })
    },

    deleteLocal: (id) => {
      return commit(async () => {
        await call(
          `/api/workspace/nodes/${encodeURIComponent(id)}?revision=${get().revision}`,
          {
            method: "DELETE",
          }
        )
      })
    },

    deleteRemote: (name) => {
      return commit(async () => {
        await call(`/api/remotes/${encodeURIComponent(name)}`, {
          method: "DELETE",
        })
      })
    },

    addFavoritePath: (path) => {
      const clean = path.trim()
      if (
        !isLocalPath(clean) ||
        localNodeFavoritePaths(get().nodes).includes(clean)
      ) {
        return Promise.resolve(false)
      }
      return get()
        .createLocal({ label: favoritePathLabel(clean), local_path: clean })
        .then(() => true)
    },

    removeFavoritePath: (path) => {
      const clean = path.trim()
      const ids = get()
        .nodes.filter(
          (node) => node.kind === "local" && node.local_path?.trim() === clean
        )
        .map((node) => node.id)
      if (ids.length === 0) {
        return Promise.resolve(false)
      }
      let removed = false
      return commit(async () => {
        for (const id of ids) {
          try {
            await call(
              `/api/workspace/nodes/${encodeURIComponent(id)}?revision=${get().revision}`,
              {
                method: "DELETE",
              }
            )
            removed = true
            // 刷新 revision，供下一个删除使用（commit 结束后还会再刷一次）。
            await get().load()
          } catch {
            // call() 已经提示错误（如节点仍被任务引用）；继续尝试其余节点。
          }
        }
      }).then(() => removed)
    },
  }
})
