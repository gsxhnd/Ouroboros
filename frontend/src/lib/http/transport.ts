import i18n from "@/i18n"
import { getAuthToken } from "@/lib/auth"

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export type ApiResult = {
  ok: boolean
  status: number
  statusText: string
  ms: number
  contentType: string
  bodyText: string
  json: unknown | null
}

const METHODS_WITH_BODY = new Set<HttpMethod>(["POST", "PUT", "PATCH"])

/**
 * 默认请求超时：没有它，对端不回包时 promise 永远不 settle，调用方的
 * busy/pending 状态与 sync-store 的串行写队列会被单个卡死请求冻结。
 * 长时间的文件传输类调用（复制/移动/purge）传 timeoutMs: 0 显式关闭——
 * 中途 abort 会连带取消服务端正在跑的 rclone 操作。
 */
const DEFAULT_TIMEOUT_MS = 120_000

export async function sendApiRequest(options: {
  method: HttpMethod
  path: string
  body: string
  signal?: AbortSignal
  /** 毫秒；0 表示不设超时。 */
  timeoutMs?: number
}): Promise<ApiResult> {
  const started = performance.now()
  const headers = new Headers()
  // server 模式绑定非回环地址时后端要求 Bearer token；回环模式没有 token，
  // 这个头不会被设置。
  const token = getAuthToken()
  if (token) {
    headers.set(`Authorization`, `Bearer ${token}`)
  }
  // 调用方自带 signal（如 API playground 的手动中止）时完全交由它控制。
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const signal =
    options.signal ??
    (timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined)
  const init: RequestInit = {
    method: options.method,
    signal,
    credentials: "same-origin",
    headers,
  }

  const trimmed = options.body.trim()
  if (trimmed && METHODS_WITH_BODY.has(options.method)) {
    headers.set("Content-Type", "application/json")
    init.body = trimmed
  }

  try {
    const response = await fetch(options.path, init)
    const bodyText = await response.text()
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      ms: Math.round(performance.now() - started),
      contentType: response.headers.get("content-type") ?? "",
      bodyText,
      json: parseJson(bodyText),
    }
  } catch (error) {
    const message =
      error instanceof DOMException && error.name === "TimeoutError"
        ? i18n.t("errors.timeout")
        : error instanceof Error && error.message
          ? error.message
          : i18n.t("errors.networkFallback")
    return {
      ok: false,
      status: 0,
      statusText: message,
      ms: Math.round(performance.now() - started),
      contentType: "",
      bodyText: message,
      json: null,
    }
  }
}

function parseJson(text: string): unknown | null {
  if (!text) {
    return null
  }
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * EventSource 与浏览器直接发起的下载都无法设置 Authorization 头，改用
 * access_token 查询参数携带 token；未配置 token（回环模式）时原样返回。
 */
export function withAccessToken(path: string): string {
  const token = getAuthToken()
  if (!token) {
    return path
  }
  const separator = path.includes("?") ? "&" : "?"
  return `${path}${separator}access_token=${encodeURIComponent(token)}`
}
