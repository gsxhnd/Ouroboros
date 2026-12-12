import i18n from "@/i18n"
import { withAccessToken } from "@/lib/http/transport"

const SSE_EVENT_NAMES = ["job", "mount", "download"] as const

/** 服务端每 15s 发一次 ping 事件；超过 3 个周期没动静视为连接僵死。 */
const PING_INTERVAL_MS = 15_000
const STALE_AFTER_MS = 45_000
/** 重连退避：1s、2s、4s … 上限 15s。 */
const RECONNECT_BASE_MS = 1_000
const RECONNECT_MAX_MS = 15_000

export type EventSourceOptions = {
  /**
   * 断连后是否自动重连（默认 true）。连接建立后服务端状态可能已变化，
   * 调用方应借助 onOpen 重新拉取快照来补齐断连期间错过的事件。
   * 交互式调试（API playground）应传 false，保持“断开即停止”的语义。
   */
  reconnect?: boolean
}

/**
 * Subscribes to a server-sent event stream.
 *
 * 两层保活：浏览器自身的 EventSource 重试只覆盖“进建立连接”阶段；一旦
 * 连接进入 CLOSED（非 2xx、MIME 不符、或网络反复失败），这里按退避重新
 * 订阅——否则实时更新会静默死亡，直到用户切路由或刷新页面。服务端每次
 * 心跳都会发 ping 事件，超过 STALE_AFTER_MS 没有任何消息（含 ping）说明
 * 连接僵死（休眠恢复、NAT 掐流），主动关闭并重连。
 *
 * `onOpen` 在每次（重）连接成功后触发，参数表示是否为重连：首次连接由
 * 调用方自己拉一次快照，重连时用它补齐断连期间错过的事件。
 */
export function openEventSource(
  path: string,
  onEvent: (eventName: string, data: string) => void,
  onError: (message: string) => void = () => undefined,
  onOpen?: (reconnected: boolean) => void,
  options: EventSourceOptions = {}
): () => void {
  const reconnect = options.reconnect ?? true
  let source: EventSource | null = null
  let closed = false
  let attempts = 0
  let retryTimer: number | null = null
  let watchdog: number | null = null
  let lastActivity = Date.now()
  // 一次断连 streak 只提示一次，避免网络长时间中断时刷屏。
  let notified = false
  // 第几次 attach：>1 说明是重连，onOpen 据此决定是否回拉快照。
  let attachCount = 0

  const stopTimers = () => {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer)
      retryTimer = null
    }
    if (watchdog !== null) {
      window.clearInterval(watchdog)
      watchdog = null
    }
  }

  const scheduleReconnect = () => {
    if (closed || !reconnect) {
      return
    }
    const delay = Math.min(
      RECONNECT_BASE_MS * 2 ** Math.min(attempts, 10),
      RECONNECT_MAX_MS
    )
    attempts += 1
    retryTimer = window.setTimeout(() => {
      retryTimer = null
      if (!closed) {
        attach()
      }
    }, delay)
  }

  const fail = (target: EventSource) => {
    target.close()
    if (!notified) {
      notified = true
      onError(i18n.t("errors.realtimeDisconnected"))
    }
    scheduleReconnect()
  }

  const attach = () => {
    stopTimers()
    attachCount += 1
    const next = new EventSource(withAccessToken(path))
    source = next
    lastActivity = Date.now()

    const touch = () => {
      lastActivity = Date.now()
    }

    for (const name of SSE_EVENT_NAMES) {
      next.addEventListener(name, (event) => {
        touch()
        onEvent(name, (event as MessageEvent<string>).data)
      })
    }
    // 服务端心跳：注释行不会暴露给页面，ping 事件是唯一的存活信号。
    next.addEventListener("ping", touch)

    next.onopen = () => {
      attempts = 0
      notified = false
      touch()
      onOpen?.(attachCount > 1)
    }

    next.onerror = () => {
      if (closed) {
        return
      }
      // CONNECTING 表示浏览器仍在自行重试；只有 CLOSED 才是终态失败。
      if (next.readyState === EventSource.CLOSED) {
        fail(next)
      }
    }

    watchdog = window.setInterval(() => {
      if (closed || source !== next) {
        return
      }
      // 只处理“已建立但静默”的僵尸连接；CONNECTING 由浏览器自己重试。
      if (
        next.readyState === EventSource.OPEN &&
        Date.now() - lastActivity > STALE_AFTER_MS
      ) {
        fail(next)
      }
    }, PING_INTERVAL_MS)
  }

  attach()

  return () => {
    closed = true
    stopTimers()
    source?.close()
    source = null
  }
}

/** 解析 SSE 事件体 `{ type, data }` 中的 data 字段；格式不符时返回 null。 */
export function parseEventPayload<T>(raw: string): T | null {
  try {
    const envelope = JSON.parse(raw) as { data?: T }
    return envelope.data ?? null
  } catch {
    return null
  }
}
