import { create } from "zustand"

/**
 * 访问令牌（server 模式绑定非回环地址时后端要求 Bearer token）。
 * token 存在 localStorage；从未收到 401 时（桌面、本机回环）不做任何事。
 */
const TOKEN_KEY = "ourboros.token"

type AuthState = {
  /** 服务端要求鉴权（收到过 401）时为 true，由 TokenGate 读取。 */
  required: boolean
  markUnauthorized: () => void
}

export const useAuthStore = create<AuthState>()((set) => ({
  required: false,
  markUnauthorized: () => set({ required: true }),
}))

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    // 站点数据被禁用（隐私模式、沙箱 iframe）时 localStorage 抛
    // SecurityError。这里必须吞掉：它在每个请求发出之前被调用，一旦
    // 抛出，整个前端会在请求发出前就失败。读不到 token 只退回无鉴权
    // 模式，由服务端 401 决定是否需要输入。
    return null
  }
}

/** 保存 token 并刷新页面，让所有 store 用新凭证重新拉取数据。 */
export function saveAuthToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token.trim())
  } catch {
    // 存不下就不能假装成功（随后 reload 会把 token 丢掉，用户面对
    // 一个无提示的 401 循环）；抛出让调用方给出可见的错误提示。
    throw new Error("token storage unavailable")
  }
  window.location.reload()
}
