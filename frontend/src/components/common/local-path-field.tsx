import { useEffect, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import {
  FolderIcon,
  HouseIcon,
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
import { useStorageStore } from "@/stores/storage-store"

/**
 * 本地路径输入框：输入框尾部带一个收藏菜单（星形按钮）。
 * “收藏的路径”就是存储页的本地存储节点（workspace 节点），加上服务端家
 * 目录作为常驻入口。点击即填入；当前值合法时可直接收藏到存储（新建本地
 * 节点，标签取路径末段）或从存储移除。所有选本地路径的表单共用。
 */
export function LocalPathField({
  value,
  onChange,
  id,
  placeholder,
  ariaLabel,
  invalid,
  className,
}: {
  value: string
  onChange: (value: string) => void
  id?: string
  placeholder?: string
  ariaLabel?: string
  invalid?: boolean
  /** 应用到输入框整体（如宽度与 font-mono），由调用方按原样式传入。 */
  className?: string
}) {
  const { t } = useTranslation()
  const nodes = useStorageStore((s) => s.nodes)
  const homeDir = useStorageStore((s) => s.homeDir)
  const loaded = useStorageStore((s) => s.loaded)
  const load = useStorageStore((s) => s.load)
  const addFavoritePath = useStorageStore((s) => s.addFavoritePath)
  const removeFavoritePath = useStorageStore((s) => s.removeFavoritePath)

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
    <InputGroup className={className} aria-invalid={invalid || undefined}>
      <InputGroupInput
        id={id}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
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
              {favorited ? t("common.favoriteRemove") : t("common.favoriteAdd")}
            </MenuItem>
          </MenuContent>
        </Menu>
      </InputGroupAddon>
    </InputGroup>
  )
}
