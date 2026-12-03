// 运行环境检测：纯浏览器场景的操作系统判定。
//
// 优先读 navigator.userAgentData.platform（Chromium 系，不受 UA 冻结影响），
// 否则解析 navigator.userAgent。
// 注意 iPad 桌面模式的 UA 自称 Macintosh，会被判成 macos——对快捷键提示
// 等用途反而是正确行为（外接键盘同样有 ⌘ 键）。

/** 应用关心的操作系统枚举；识别不了的统一归为 unknown。 */
export type Os = "macos" | "windows" | "linux" | "android" | "ios" | "unknown"

type NavigatorWithUaData = Navigator & {
  userAgentData?: { platform?: string }
}

/** 浏览器侧判定：UAData.platform 优先，回退到 UA 字符串解析。 */
function detectBrowserOs(): Os {
  const uaData = (navigator as NavigatorWithUaData).userAgentData
  const source = (uaData?.platform ?? navigator.userAgent).toLowerCase()
  // 顺序即优先级：手机系统先于桌面（Android UA 同时含 "linux"）。
  if (/iphone|ipad|ipod/.test(source)) return "ios"
  if (/android/.test(source)) return "android"
  if (/win/.test(source)) return "windows"
  if (/mac/.test(source)) return "macos"
  if (/linux|cros/.test(source)) return "linux"
  return "unknown"
}

/** 当前操作系统，用于 ⌘/Ctrl 提示等与平台相关的差异。 */
export const os: Os = detectBrowserOs()

/** 操作系统判定，用于快捷键提示等差异。 */
export const isMacOs = os === "macos"
