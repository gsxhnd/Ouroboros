import * as React from "react"

export type Theme = "dark" | "light" | "system"
export type ResolvedTheme = "dark" | "light"

/** 主题色预设，与 index.css 里的 [data-accent="…"] 一一对应。 */
export const ACCENTS = [
  "indigo",
  "blue",
  "teal",
  "green",
  "violet",
  "orange",
] as const
export type Accent = (typeof ACCENTS)[number]

/** 圆角档位，对应 index.css 里的 [data-radius="…"]。 */
export const RADII = ["sm", "md", "lg"] as const
export type Radius = (typeof RADII)[number]

/** 界面密度，对应 index.css 里的 [data-density="…"]。 */
export const DENSITIES = ["compact", "comfortable"] as const
export type Density = (typeof DENSITIES)[number]

type ThemeProviderProps = {
  children: React.ReactNode
  defaultTheme?: Theme
  storageKey?: string
  disableTransitionOnChange?: boolean
}

type ThemeProviderState = {
  theme: Theme
  /** 实际生效的明暗：theme 为 system 时跟随系统偏好。 */
  resolvedTheme: ResolvedTheme
  setTheme: (theme: Theme) => void
  accent: Accent
  setAccent: (accent: Accent) => void
  radius: Radius
  setRadius: (radius: Radius) => void
  density: Density
  setDensity: (density: Density) => void
}

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"
const THEME_VALUES: Theme[] = ["dark", "light", "system"]

/** 浏览器地址栏 / 系统状态栏的颜色，与 index.css 的 --background 保持一致。 */
const THEME_COLORS = { light: "#fafbfd", dark: "#0b0e15" } as const

/** 外观偏好的出厂值；index.html 的首帧脚本用的是同一组。 */
export const APPEARANCE_DEFAULTS = {
  theme: "system",
  accent: "indigo",
  radius: "md",
  density: "comfortable",
} as const satisfies {
  theme: Theme
  accent: Accent
  radius: Radius
  density: Density
}

/** 主题沿用旧键名，其余偏好跟侧边栏 / 语言一样带 ourboros 前缀。 */
const ACCENT_KEY = "ourboros.accent"
const RADIUS_KEY = "ourboros.radius"
const DENSITY_KEY = "ourboros.density"

const ThemeProviderContext = React.createContext<
  ThemeProviderState | undefined
>(undefined)

function isTheme(value: string | null): value is Theme {
  if (value === null) {
    return false
  }

  return THEME_VALUES.includes(value as Theme)
}

/** 读不到、读不懂（隐私模式、旧版本留下的值）都退回出厂值。 */
function readStored<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T
): T {
  try {
    const value = localStorage.getItem(key)
    return value !== null && (allowed as readonly string[]).includes(value)
      ? (value as T)
      : fallback
  } catch {
    return fallback
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 存储不可用：本次会话内仍然生效，只是不跨刷新保留。
  }
}

function getSystemTheme(): ResolvedTheme {
  if (window.matchMedia(COLOR_SCHEME_QUERY).matches) {
    return "dark"
  }

  return "light"
}

function disableTransitionsTemporarily() {
  const style = document.createElement("style")
  style.appendChild(
    document.createTextNode(
      "*,*::before,*::after{-webkit-transition:none!important;transition:none!important}"
    )
  )
  document.head.appendChild(style)

  return () => {
    window.getComputedStyle(document.body)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        style.remove()
      })
    })
  }
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  if (target.isContentEditable) {
    return true
  }

  const editableParent = target.closest(
    "input, textarea, select, [contenteditable='true']"
  )
  if (editableParent) {
    return true
  }

  return false
}

export function ThemeProvider({
  children,
  defaultTheme = APPEARANCE_DEFAULTS.theme,
  storageKey = "theme",
  disableTransitionOnChange = true,
  ...props
}: ThemeProviderProps) {
  const [theme, setThemeState] = React.useState<Theme>(() =>
    readStored(storageKey, THEME_VALUES, defaultTheme)
  )
  const [accent, setAccentState] = React.useState<Accent>(() =>
    readStored(ACCENT_KEY, ACCENTS, APPEARANCE_DEFAULTS.accent)
  )
  const [radius, setRadiusState] = React.useState<Radius>(() =>
    readStored(RADIUS_KEY, RADII, APPEARANCE_DEFAULTS.radius)
  )
  const [density, setDensityState] = React.useState<Density>(() =>
    readStored(DENSITY_KEY, DENSITIES, APPEARANCE_DEFAULTS.density)
  )
  // 系统偏好单独存一份状态：resolvedTheme 要在首帧就正确（顶栏图标），
  // 不能等 effect 跑完再补；系统主题变化时这里更新。
  const [systemTheme, setSystemTheme] =
    React.useState<ResolvedTheme>(getSystemTheme)
  const resolvedTheme: ResolvedTheme = theme === "system" ? systemTheme : theme

  const setTheme = React.useCallback(
    (nextTheme: Theme) => {
      writeStored(storageKey, nextTheme)
      setThemeState(nextTheme)
    },
    [storageKey]
  )

  const setAccent = React.useCallback((nextAccent: Accent) => {
    writeStored(ACCENT_KEY, nextAccent)
    setAccentState(nextAccent)
  }, [])

  const setRadius = React.useCallback((nextRadius: Radius) => {
    writeStored(RADIUS_KEY, nextRadius)
    setRadiusState(nextRadius)
  }, [])

  const setDensity = React.useCallback((nextDensity: Density) => {
    writeStored(DENSITY_KEY, nextDensity)
    setDensityState(nextDensity)
  }, [])

  React.useEffect(() => {
    const root = document.documentElement
    const restoreTransitions = disableTransitionOnChange
      ? disableTransitionsTemporarily()
      : null

    root.classList.remove("light", "dark")
    root.classList.add(resolvedTheme)
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", THEME_COLORS[resolvedTheme])

    if (restoreTransitions) {
      restoreTransitions()
    }
  }, [resolvedTheme, disableTransitionOnChange])

  // 主题色 / 圆角 / 密度只是换属性，不改布局，不需要压掉过渡。
  React.useEffect(() => {
    const root = document.documentElement
    root.dataset.accent = accent
    root.dataset.radius = radius
    root.dataset.density = density
  }, [accent, radius, density])

  React.useEffect(() => {
    const mediaQuery = window.matchMedia(COLOR_SCHEME_QUERY)
    const handleChange = () => {
      setSystemTheme(getSystemTheme())
    }

    mediaQuery.addEventListener("change", handleChange)

    return () => {
      mediaQuery.removeEventListener("change", handleChange)
    }
  }, [])

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (isEditableTarget(event.target)) {
        return
      }

      if (event.key.toLowerCase() !== "d") {
        return
      }

      setThemeState((currentTheme) => {
        const current =
          currentTheme === "system" ? getSystemTheme() : currentTheme
        const nextTheme: Theme = current === "dark" ? "light" : "dark"

        writeStored(storageKey, nextTheme)
        return nextTheme
      })
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [storageKey])

  // 另一个标签页改了偏好：跟着切过去，key 为 null 表示整份存储被清空。
  React.useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === null || event.key === storageKey) {
        const nextTheme = event.key === null ? null : event.newValue
        setThemeState(isTheme(nextTheme) ? nextTheme : defaultTheme)
      }
      if (event.key === null || event.key === ACCENT_KEY) {
        setAccentState(
          readStored(ACCENT_KEY, ACCENTS, APPEARANCE_DEFAULTS.accent)
        )
      }
      if (event.key === null || event.key === RADIUS_KEY) {
        setRadiusState(
          readStored(RADIUS_KEY, RADII, APPEARANCE_DEFAULTS.radius)
        )
      }
      if (event.key === null || event.key === DENSITY_KEY) {
        setDensityState(
          readStored(DENSITY_KEY, DENSITIES, APPEARANCE_DEFAULTS.density)
        )
      }
    }

    window.addEventListener("storage", handleStorageChange)

    return () => {
      window.removeEventListener("storage", handleStorageChange)
    }
  }, [defaultTheme, storageKey])

  const value = React.useMemo(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
      accent,
      setAccent,
      radius,
      setRadius,
      density,
      setDensity,
    }),
    [
      theme,
      resolvedTheme,
      setTheme,
      accent,
      setAccent,
      radius,
      setRadius,
      density,
      setDensity,
    ]
  )

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => {
  const context = React.useContext(ThemeProviderContext)

  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider")
  }

  return context
}
