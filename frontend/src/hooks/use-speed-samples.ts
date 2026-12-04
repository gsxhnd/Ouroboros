import { useEffect, useId, useSyncExternalStore } from "react"

import {
  recordSpeeds,
  visibleSeries,
  type SpeedJob,
  type SpeedSeries,
} from "@/lib/sync/speed-samples"

type SampleStore = {
  series: SpeedSeries[]
  listeners: Set<() => void>
}

const sampleStores = new Map<string, SampleStore>()

function sampleStore(id: string): SampleStore {
  const existing = sampleStores.get(id)
  if (existing) {
    return existing
  }
  const created: SampleStore = { series: [], listeners: new Set() }
  sampleStores.set(id, created)
  return created
}

function publish(store: SampleStore, series: SpeedSeries[]) {
  store.series = series
  for (const listener of store.listeners) {
    listener()
  }
}

/**
 * 把运行中任务的速度按时间攒成曲线。采样存在组件外的小仓库里，
 * 这样追加一个点不会在 effect 里同步 setState。没有新采样时，
 * 定时器仍会按窗口丢掉过期的点。
 */
export function useSpeedSamples(jobs: SpeedJob[]): SpeedSeries[] {
  const id = useId()
  const store = sampleStore(id)
  const series = useSyncExternalStore(
    (listener) => {
      store.listeners.add(listener)
      return () => store.listeners.delete(listener)
    },
    () => store.series
  )

  useEffect(() => {
    const now = Date.now()
    publish(store, visibleSeries(recordSpeeds(store.series, jobs, now), now))
  }, [jobs, store])

  useEffect(() => {
    if (series.length === 0) {
      return
    }
    const timer = window.setInterval(() => {
      const now = Date.now()
      const next = visibleSeries(store.series, now)
      const changed =
        next.length !== store.series.length ||
        next.some(
          (item, index) =>
            item.points.length !== store.series[index]?.points.length
        )
      if (changed) {
        publish(store, next)
      }
    }, 5000)
    return () => window.clearInterval(timer)
  }, [series.length, store])

  useEffect(
    () => () => {
      sampleStores.delete(id)
    },
    [id]
  )

  return series
}
