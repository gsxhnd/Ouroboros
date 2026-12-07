import { joinPath } from "../paths.ts"
import type { ListItem } from "../types.ts"

/** 一条目录补全建议：显示名与点击后填入的完整本地路径。 */
export type PathSuggestion = { name: string; path: string }

/** 输入框路径拆出的父目录与正在输入的名字前缀。 */
export type PathSuggestionBase = { base: string; prefix: string }

/**
 * 把本地路径输入拆成「要列举的父目录」和「正在输入的名字前缀」。
 * `~` 用服务端家目录展开；路径以分隔符结尾时列举该目录本身的子目录，
 * 方便逐级点选。非本地路径或无家目录可用时返回 null。
 */
export function pathSuggestionBase(
  value: string,
  homeDir?: string | null
): PathSuggestionBase | null {
  const raw = value.trim()
  if (!raw) {
    return null
  }
  let path = raw
  if (raw === "~") {
    const home = homeDir?.replace(/\/+$/, "")
    return home ? { base: home, prefix: "" } : null
  }
  if (raw.startsWith("~/")) {
    const home = homeDir?.replace(/\/+$/, "")
    if (!home) {
      return null
    }
    path = `${home}${raw.slice(1)}`
  } else if (!raw.startsWith("/")) {
    return null
  }
  if (path === "/") {
    return { base: "/", prefix: "" }
  }
  if (path.endsWith("/")) {
    return { base: path.replace(/\/+$/, "") || "/", prefix: "" }
  }
  const index = path.lastIndexOf("/")
  if (index < 0) {
    return null
  }
  return {
    base: index === 0 ? "/" : path.slice(0, index),
    prefix: path.slice(index + 1),
  }
}

/**
 * 从一次目录列表里筛出匹配前缀的子目录：只保留目录、按名称排序并限制
 * 条数；前缀为空（以 / 结尾）时列出全部子目录。
 */
export function directorySuggestions(
  items: ListItem[],
  base: string,
  prefix: string,
  limit = 8
): PathSuggestion[] {
  const query = prefix.toLowerCase()
  return items
    .filter((item) => item.is_dir && Boolean(item.name))
    .map((item) => ({
      name: item.name ?? "",
      path: joinPath(base, item.name ?? ""),
    }))
    .filter((item) => !query || item.name.toLowerCase().startsWith(query))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, limit)
}
