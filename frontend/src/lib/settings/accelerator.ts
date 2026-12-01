// 快捷键（accelerator）纯逻辑：与 internal/settings 的 validateAccelerator
// 对齐——修饰键用 "+" 连接、最后一段是单个按键；修饰键集合为 Wails 认识的
// 那几个（cmdorctrl / ctrl / alt / option / shift / super…）。
// 这里只做三件事：把存储的 accelerator 拆成展示按键、把真实键盘事件
// 转回 accelerator（录制）、给出录制时按住修饰键的实时展示。
// 函数一律接收 isMac 参数而非自行探测（lib/platform 依赖浏览器对象，
// Node 测试环境加载不了），调用方从 usePlatform / isMacOs 取值传入。

export type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>

/** 修饰键的 event.key 值；录制时遇到它们只更新提示，不算完成。 */
const MODIFIER_KEYS = new Set(["Meta", "Control", "Alt", "Shift"])

/** 修饰键在存储串里的规范名，顺序即写入顺序（与默认值风格一致）。 */
type StoredMod = "CmdOrCtrl" | "Ctrl" | "Super" | "Alt" | "Shift"

/** 修饰键 → 各平台展示符号；mac 沿用 shadcn/command 面板的 Kbd 习惯。 */
const MOD_TOKENS_MAC: Record<string, string> = {
  cmdorctrl: "⌘",
  cmd: "⌘",
  command: "⌘",
  super: "⌘",
  meta: "⌘",
  ctrl: "⌃",
  control: "⌃",
  optionoralt: "⌥",
  alt: "⌥",
  option: "⌥",
  shift: "⇧",
}

const MOD_TOKENS_OTHER: Record<string, string> = {
  cmdorctrl: "Ctrl",
  cmd: "Cmd",
  command: "Cmd",
  super: "Win",
  meta: "Win",
  ctrl: "Ctrl",
  control: "Ctrl",
  optionoralt: "Alt",
  alt: "Alt",
  option: "Alt",
  shift: "Shift",
}

/** 特殊按键的展示；箭头等用符号，其余原样。 */
const KEY_DISPLAY: Record<string, string> = {
  Space: "Space",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Del",
  Plus: "+",
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
  Escape: "Esc",
}

function displayKey(key: string): string {
  if (/^[a-z]$/i.test(key)) {
    return key.toUpperCase()
  }
  return KEY_DISPLAY[key] ?? key
}

/**
 * 存储串 → 按键展示序列，如 "CmdOrCtrl+Shift+O" → ["⌘","⇧","O"]（mac）
 * 或 ["Ctrl","Shift","O"]。未知修饰键原样展示，方便发现手改坏的配置。
 */
export function acceleratorChips(
  accelerator: string,
  isMac: boolean
): string[] {
  const parts = accelerator.split("+").filter((part) => part.trim() !== "")
  if (parts.length === 0) {
    return []
  }
  const tokens: string[] = []
  for (const part of parts.slice(0, -1)) {
    const table = isMac ? MOD_TOKENS_MAC : MOD_TOKENS_OTHER
    tokens.push(table[part.toLowerCase()] ?? part)
  }
  tokens.push(displayKey(parts[parts.length - 1]))
  return tokens
}

/**
 * 录制中按住修饰键的实时展示。直接读事件标志位，
 * keydown / keyup 都能用（keyup 时被松开的键已经不在标志位里）。
 */
export function modifierTokens(
  event: ShortcutKeyEvent,
  isMac: boolean
): string[] {
  const tokens: string[] = []
  const primary = isMac ? event.metaKey : event.ctrlKey
  const secondary = isMac ? event.ctrlKey : event.metaKey
  if (primary) {
    tokens.push(isMac ? "⌘" : "Ctrl")
  }
  if (secondary) {
    tokens.push(isMac ? "⌃" : "Win")
  }
  if (event.altKey) {
    tokens.push(isMac ? "⌥" : "Alt")
  }
  if (event.shiftKey) {
    tokens.push("⇧")
  }
  return tokens
}

/** event.key → accelerator 按键名；识别不了返回 null（继续等待）。 */
function keyName(key: string): string | null {
  // "+" 是分隔符，必须写成 Plus；空格是单字符但有自己的名字。
  if (key === "+") {
    return "Plus"
  }
  if (key === " ") {
    return "Space"
  }
  if (key.length === 1) {
    // 字母统一大写，其余单字符原样。
    return /^[a-z]$/i.test(key) ? key.toUpperCase() : key
  }
  if (/^F\d{1,2}$/.test(key)) {
    return key
  }
  const named: Record<string, string> = {
    Enter: "Enter",
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Delete",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
  }
  return named[key] ?? null
}

/**
 * 真实键盘事件 → 存储串。修饰键只按住不按键时返回 null；
 * 平台差异在这里折算：mac 的 ⌘ 与其他平台的 Ctrl 都写成 CmdOrCtrl，
 * 保持默认值「一次配置全平台生效」的语义。裸按键（无修饰键）不收，
 * F 功能键除外——它们作为全局快捷键是合理的。
 */
export function acceleratorFromEvent(
  event: ShortcutKeyEvent,
  isMac: boolean
): string | null {
  if (MODIFIER_KEYS.has(event.key)) {
    return null
  }
  const key = keyName(event.key)
  if (!key) {
    return null
  }
  const mods: StoredMod[] = []
  if (isMac) {
    if (event.metaKey) {
      mods.push("CmdOrCtrl")
    }
    if (event.ctrlKey) {
      mods.push("Ctrl")
    }
  } else {
    if (event.ctrlKey) {
      mods.push("CmdOrCtrl")
    }
    if (event.metaKey) {
      mods.push("Super")
    }
  }
  if (event.altKey) {
    mods.push("Alt")
  }
  if (event.shiftKey) {
    mods.push("Shift")
  }
  if (mods.length === 0 && !/^F\d{1,2}$/.test(key)) {
    return null
  }
  return [...mods, key].join("+")
}
