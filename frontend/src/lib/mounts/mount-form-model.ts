import { isLocalPath } from "../paths.ts"
import type { RemoteInfo, StorageNode } from "@/lib/types"

/** 新建挂载表单的四个输入；提交时 remote + remotePath 组成 source。 */
export type MountFormValues = {
  name: string
  remote: string
  remotePath: string
  localPath: string
}

export type MountFormErrorKey =
  | "nameRequired"
  | "remoteRequired"
  | "remotePathInvalid"
  | "localPathInvalid"

export type MountFormErrors = Partial<
  Record<keyof MountFormValues, MountFormErrorKey>
>

/** 校验错误只存键，界面层再用 t(`mounts.${key}`) 翻译。 */
export function validateMountForm(values: MountFormValues): MountFormErrors {
  const errors: MountFormErrors = {}
  const name = values.name.trim()
  const remote = values.remote.trim()
  const remotePath = values.remotePath.trim()
  const localPath = values.localPath.trim()

  if (!name) {
    errors.name = "nameRequired"
  }
  if (!remote) {
    errors.remote = "remoteRequired"
  }
  if (remotePath && isLocalPath(remotePath)) {
    errors.remotePath = "remotePathInvalid"
  }
  if (!isLocalPath(localPath)) {
    errors.localPath = "localPathInvalid"
  }
  return errors
}

/** 已配置的 rclone remote；带类型标签，重名只保留一项。 */
export function remoteOptions(remotes: RemoteInfo[]) {
  const seen = new Set<string>()
  const options: Array<{ value: string; label: string }> = []
  for (const remote of remotes) {
    const name = remote.name.trim()
    if (!name || seen.has(name)) {
      continue
    }
    seen.add(name)
    options.push({
      value: name,
      label: remote.type ? `${name} · ${remote.type}` : name,
    })
  }
  return options
}

export type LocalStorageOption = {
  /** 表单值就是路径本身。 */
  value: string
  /** 存储节点名称，家目录 / 自定义路径时等于路径末段。 */
  name: string
  path: string
  source: "home" | "favorite" | "custom"
}

/**
 * 本地可选项 = 家目录 + 存储页的本地工作区节点（收藏路径）。
 * 按路径去重；无效路径与 remote 节点不进列表。
 */
export function localStorageOptions(
  nodes: StorageNode[],
  homeDir: string | null
): LocalStorageOption[] {
  const options: LocalStorageOption[] = []
  const seen = new Set<string>()

  const home = homeDir?.trim() ?? ""
  if (home && isLocalPath(home)) {
    seen.add(home)
    options.push({ value: home, name: home, path: home, source: "home" })
  }

  for (const node of nodes) {
    if (node.kind !== "local") {
      continue
    }
    const path = node.local_path?.trim() ?? ""
    if (!path || !isLocalPath(path) || seen.has(path)) {
      continue
    }
    seen.add(path)
    options.push({
      value: path,
      name: node.label.trim() || path,
      path,
      source: "favorite",
    })
  }
  return options
}

/** 手输的合法路径不在收藏里时，临时补一项，避免下拉框显示空白。 */
export function withCustomLocalOption(
  options: LocalStorageOption[],
  currentPath: string
): LocalStorageOption[] {
  const path = currentPath.trim()
  if (!isLocalPath(path) || options.some((option) => option.value === path)) {
    return options
  }
  return [
    {
      value: path,
      name: path,
      path,
      source: "custom",
    },
    ...options,
  ]
}
