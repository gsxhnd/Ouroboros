import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import {
  FolderIcon,
  HouseIcon,
  LoaderCircleIcon,
  PlusIcon,
  StarIcon,
  StarOffIcon,
} from "lucide-react"

import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { isLocalPath } from "@/lib/paths"
import { localNodeFavoritePaths } from "@/lib/local-paths/favorites"
import {
  directorySuggestions,
  pathSuggestionBase,
  type PathSuggestion,
} from "@/lib/local-paths/suggest"
import { useStorageStore } from "@/stores/storage-store"
import { callQuiet } from "@/lib/http/client"
import type { FilesResponse } from "@/lib/types"
import { cn } from "cn"

/**
 * 本地路径输入框：输入框尾部带一个收藏菜单（星形按钮）。
 * “收藏的路径”就是存储页的本地存储节点（workspace 节点），加上服务端家
 * 目录作为常驻入口。点击即填入；当前值合法时可直接收藏到存储（新建本地
 * 节点，标签取路径末段）或从存储移除。所有选本地路径的表单共用。
 *
 * 打开 `suggest` 后，输入时会按当前路径的父目录给出子目录建议：点击建
 * 议填入并追加分隔符，继续列出下一级，方便在文件页逐级浏览本地目录。
 */
export function LocalPathField({
  value,
  onChange,
  id,
  placeholder,
  ariaLabel,
  invalid,
  className,
  suggest = false,
}: {
  value: string
  onChange: (value: string) => void
  id?: string
  placeholder?: string
  ariaLabel?: string
  invalid?: boolean
  /** 应用到输入框整体（如宽度与 font-mono），由调用方按原样式传入。 */
  className?: string
  /** 输入时显示本地子目录建议；只在需要浏览目录的场景开启。 */
  suggest?: boolean
}) {
  const { t } = useTranslation()
  const nodes = useStorageStore((s) => s.nodes)
  const homeDir = useStorageStore((s) => s.homeDir)
  const loaded = useStorageStore((s) => s.loaded)
  const load = useStorageStore((s) => s.load)
  const addFavoritePath = useStorageStore((s) => s.addFavoritePath)
  const removeFavoritePath = useStorageStore((s) => s.removeFavoritePath)

  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [suggestions, setSuggestions] = useState<PathSuggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(-1)
  const listboxID = useId()

  useEffect(() => {
    if (!loaded) {
      void load()
    }
  }, [loaded, load])

  const favorites = useMemo(() => localNodeFavoritePaths(nodes), [nodes])

  const current = value.trim()
  const favorited = favorites.includes(current)
  const canFavorite = isLocalPath(current)
  const hasEntries = Boolean(homeDir) || favorites.length > 0

  const query = useMemo(
    () => (suggest ? pathSuggestionBase(value, homeDir) : null),
    [suggest, value, homeDir]
  )
  const canSuggest = query !== null
  const base = query?.base ?? ""
  const prefix = query?.prefix ?? ""
  const open =
    suggest && focused && !dismissed && (loading || suggestions.length > 0)

  // 前缀变化后重新列举父目录；250ms 防抖避免逐字输入时反复请求 RC。
  // 输入/聚焦事件会先清空上一轮建议，effect 里只做异步请求，避免在
  // effect 内同步 setState 触发额外渲染。
  useEffect(() => {
    if (!canSuggest || !focused || dismissed) {
      return
    }
    let live = true
    const timer = window.setTimeout(() => {
      if (!live) {
        return
      }
      setLoading(true)
      void (async () => {
        try {
          const params = new URLSearchParams({ fs: base, remote: "" })
          const data = await callQuiet<FilesResponse>(`/api/files?${params}`)
          if (!live) {
            return
          }
          setSuggestions(directorySuggestions(data.items, base, prefix))
        } catch {
          if (live) {
            setSuggestions([])
          }
        } finally {
          if (live) {
            setLoading(false)
          }
        }
      })()
    }, 250)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [canSuggest, focused, dismissed, base, prefix])

  const pick = (suggestion: PathSuggestion) => {
    setDismissed(false)
    setSuggestions([])
    setLoading(false)
    setActive(-1)
    onChange(`${suggestion.path}/`)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!open) {
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setActive((index) =>
        suggestions.length === 0 ? -1 : (index + 1) % suggestions.length
      )
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setActive((index) =>
        suggestions.length === 0
          ? -1
          : index <= 0
            ? suggestions.length - 1
            : index - 1
      )
    } else if (event.key === "Escape") {
      event.preventDefault()
      setDismissed(true)
      setActive(-1)
    } else if (event.key === "Enter" && active >= 0) {
      const suggestion = suggestions[active]
      if (suggestion) {
        event.preventDefault()
        pick(suggestion)
      }
    }
  }

  const toggleFavorite = async () => {
    try {
      const changed = favorited
        ? await removeFavoritePath(current)
        : await addFavoritePath(current)
      if (!changed) {
        return
      }
      toast.success(
        favorited
          ? t("common.favoriteRemoved", { path: current })
          : t("common.favoriteAdded", { path: current })
      )
    } catch {
      // call() 已经弹出错误提示。
    }
  }

  return (
    <div className="relative w-full">
      <InputGroup className={className} aria-invalid={invalid || undefined}>
        <InputGroupInput
          id={id}
          role={suggest ? "combobox" : undefined}
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-expanded={suggest ? open : undefined}
          aria-controls={suggest && open ? listboxID : undefined}
          aria-autocomplete={suggest ? "list" : undefined}
          aria-activedescendant={
            suggest && open && active >= 0
              ? `${listboxID}-option-${active}`
              : undefined
          }
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            setDismissed(false)
            setSuggestions([])
            setLoading(false)
            setActive(-1)
            onChange(event.target.value)
          }}
          onFocus={() => {
            setFocused(true)
            setDismissed(false)
            setSuggestions([])
            setLoading(false)
            setActive(-1)
          }}
          onBlur={() => {
            setFocused(false)
            setActive(-1)
          }}
          onKeyDown={handleKeyDown}
        />
        <InputGroupAddon align="inline-end">
          <Menu>
            <MenuTrigger
              render={
                <InputGroupButton
                  size="icon-xs"
                  aria-label={t("common.pathFavorites")}
                  disabled={!hasEntries && !canFavorite}
                />
              }
            >
              <StarIcon />
            </MenuTrigger>
            <MenuContent className="max-w-[min(80vw,28rem)] min-w-56">
              {homeDir ? (
                <MenuItem onClick={() => onChange(homeDir)}>
                  <HouseIcon className="text-muted-foreground" />
                  <span className="truncate font-mono" title={homeDir}>
                    {homeDir}
                  </span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {t("common.homeDirectory")}
                  </span>
                </MenuItem>
              ) : null}
              {favorites.map((path) => (
                <MenuItem key={path} onClick={() => onChange(path)}>
                  <FolderIcon className="text-muted-foreground" />
                  <span className="truncate font-mono" title={path}>
                    {path}
                  </span>
                </MenuItem>
              ))}
              {!hasEntries ? (
                <MenuItem disabled>{t("common.favoritesEmpty")}</MenuItem>
              ) : null}
              {hasEntries ? <MenuSeparator /> : null}
              <MenuItem
                disabled={!canFavorite}
                onClick={() => void toggleFavorite()}
              >
                {favorited ? (
                  <StarOffIcon className="text-muted-foreground" />
                ) : (
                  <PlusIcon className="text-muted-foreground" />
                )}
                {favorited
                  ? t("common.favoriteRemove")
                  : t("common.favoriteAdd")}
              </MenuItem>
            </MenuContent>
          </Menu>
        </InputGroupAddon>
      </InputGroup>
      {open ? (
        <div
          id={listboxID}
          role="listbox"
          aria-label={t("common.pathSuggestions")}
          className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-lg border bg-popover p-1 text-sm shadow-lg ring-1 ring-foreground/10"
        >
          {suggestions.length === 0 ? (
            <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
              <LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden />
              {t("common.pathSuggestionsLoading")}
            </p>
          ) : (
            suggestions.map((suggestion, index) => (
              <button
                key={suggestion.path}
                id={`${listboxID}-option-${index}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start outline-none hover:bg-muted",
                  index === active && "bg-muted"
                )}
                title={suggestion.path}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(suggestion)}
              >
                <FolderIcon
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden
                />
                <span className="truncate font-mono">{suggestion.name}</span>
                <span className="ms-auto min-w-0 truncate text-xs text-muted-foreground">
                  {base}
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
