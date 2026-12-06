import i18n from "i18next"
import { initReactI18next } from "react-i18next"

const LOCALES = ["zh", "en"] as const
export type Locale = (typeof LOCALES)[number]
const DEFAULT_LOCALE: Locale = "zh"

const STORAGE_KEY = "ourboros.lang"

/**
 * 语言包按需加载。两份 JSON 一起静态打进来是 57KB，而绝大多数用户一辈子
 * 只看一种语言——主包只带当前这一份，切换时再拉另一份。
 */
const LOADERS: Record<Locale, () => Promise<{ default: unknown }>> = {
  zh: () => import("./locales/zh.json"),
  en: () => import("./locales/en.json"),
}

const loaded = new Set<Locale>()

async function ensureLocale(locale: Locale): Promise<void> {
  if (loaded.has(locale)) {
    return
  }
  const bundle = (await LOADERS[locale]()).default
  i18n.addResourceBundle(locale, "translation", bundle, true, true)
  loaded.add(locale)
}

function detectLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored && (LOCALES as readonly string[]).includes(stored)) {
      return stored as Locale
    }
  } catch {
    // localStorage 不可用时跳过，继续探测系统语言。
  }
  return navigator.language.toLowerCase().startsWith("zh")
    ? DEFAULT_LOCALE
    : "en"
}

/**
 * 初始化 i18n 并加载当前语言包。必须在渲染之前 await 完成：语言包是异步
 * 拉的，先渲染会让首屏闪一屏原始 key。
 */
export async function setupI18n(): Promise<void> {
  const locale = detectLocale()
  await i18n.use(initReactI18next).init({
    resources: {},
    lng: locale,
    // 只加载了当前语言，没有别的可回退；缺失的 key 原样显示。
    fallbackLng: locale,
    // React 自己会转义插值，i18next 不需要再转义一遍。
    interpolation: { escapeValue: false },
  })
  await ensureLocale(locale)
  document.documentElement.lang = locale
}

/** 切换界面语言并记住选择；用于语言切换按钮等非 Hook 场景。 */
export async function changeLanguage(next: Locale): Promise<void> {
  await ensureLocale(next)
  await i18n.changeLanguage(next)
  try {
    window.localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // 忽略存储失败，语言切换在本次会话内仍然生效。
  }
  document.documentElement.lang = next
}

export default i18n
