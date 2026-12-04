import { useEffect, useState } from "react"

import { callQuiet } from "@/lib/http/client"
import type { JobSnapshot, MountSnapshot, SyncTask } from "@/lib/types"

export type OverviewPulse = {
  tasks: SyncTask[]
  jobs: JobSnapshot[]
  mounts: MountSnapshot[]
}

/**
 * 概览各卡片共用的工作区脉搏：任务、运行中的传输与挂载。
 * 一次拉取三份快照并每 5s 轮询；接口失败时按空列表处理，不打扰用户。
 */
export function useOverviewPulse(): OverviewPulse | null {
  const [pulse, setPulse] = useState<OverviewPulse | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const [tasks, jobs, mounts] = await Promise.all([
        callQuiet<{ tasks: SyncTask[] }>("/api/sync/tasks").catch(() => ({
          tasks: [] as SyncTask[],
        })),
        callQuiet<{ jobs: JobSnapshot[] }>("/api/sync/jobs").catch(() => ({
          jobs: [] as JobSnapshot[],
        })),
        callQuiet<{ mounts: MountSnapshot[] }>("/api/mounts").catch(() => ({
          mounts: [] as MountSnapshot[],
        })),
      ])
      if (cancelled) {
        return
      }
      setPulse({
        tasks: tasks.tasks ?? [],
        jobs: jobs.jobs ?? [],
        mounts: mounts.mounts ?? [],
      })
    }
    void load()
    const timer = window.setInterval(() => void load(), 5000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  return pulse
}
