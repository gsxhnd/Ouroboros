import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  AppWindowIcon,
  LogOutIcon,
  PanelRightIcon,
  PowerIcon,
  RefreshCcwIcon,
  RotateCcwIcon,
  SaveIcon,
} from "lucide-react"
import { toast } from "sonner"

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Label } from "@/components/ui/label"
import { SwitchField } from "@/components/common/switch-field"
import { useSettingsDocument } from "@/hooks/use-settings"
import { formatTime } from "@/lib/format"
import { isMacOs } from "@/lib/platform"
import {
  acceleratorChips,
  acceleratorFromEvent,
  modifierTokens,
} from "@/lib/settings/accelerator"
import type {
  SettingsDocument,
  SettingsPatchBody,
  ShortcutAction,
} from "@/lib/types"
import { cn } from "cn"

/** 与 internal/settings 中的 DefaultShortcuts 保持一致。 */
const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = {
  show_main: "CmdOrCtrl+Shift+O",
  toggle_panel: "CmdOrCtrl+Shift+P",
  toggle_rclone: "CmdOrCtrl+Shift+R",
  quit: "CmdOrCtrl+Q",
}

const SHORTCUT_ACTIONS = Object.keys(DEFAULT_SHORTCUTS) as ShortcutAction[]

/** 各动作在命令式列表里的图标。 */
const ACTION_ICONS = {
  show_main: AppWindowIcon,
  toggle_panel: PanelRightIcon,
  toggle_rclone: PowerIcon,
  quit: LogOutIcon,
} as const

/** 文档未就绪时的占位卡片，设置页各分区共用。 */
export function SettingsLoading() {
  const { t } = useTranslation()
  return (
    <Card>
      <CardContent className="text-sm text-muted-foreground">
        {t("settings.loading")}
      </CardContent>
    </Card>
  )
}

/**
 * 分区内容以 document.updated_at 作为 key：
 * 保存成功后文档更新即整体重挂载，表单回到服务端的最新值。
 */
export function ConnectionSection() {
  const { document, load, patch } = useSettingsDocument()
  if (!document) {
    return <SettingsLoading />
  }
  return (
    <ConnectionForm
      key={document.updated_at}
      document={document}
      onReload={() => void load()}
      onPatch={patch}
    />
  )
}

function ConnectionForm({
  document,
  onReload,
  onPatch,
}: {
  document: SettingsDocument
  onReload: () => void
  onPatch: (body: SettingsPatchBody) => Promise<SettingsDocument>
}) {
  const { t } = useTranslation()
  const [rcUrl, setRcUrl] = useState(document.rclone_rc_url ?? "")
  const [autoStart, setAutoStart] = useState(document.auto_start)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    try {
      await onPatch({
        auto_start: autoStart,
        rclone_rc_url: rcUrl.trim() || null,
      })
      toast.success(t("settings.saved"))
    } catch {
      // call() 已经弹出错误提示。
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.endpointTitle")}</CardTitle>
        <CardDescription>{t("settings.endpointDescription")}</CardDescription>
        <CardAction>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={t("common.refresh")}
            title={t("common.refresh")}
            onClick={onReload}
          >
            <RefreshCcwIcon />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-rc-url">{t("settings.rcUrl")}</Label>
          <Input
            id="settings-rc-url"
            className="max-w-md font-mono"
            value={rcUrl}
            placeholder={t("settings.rcUrlPlaceholder")}
            onChange={(event) => setRcUrl(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <SwitchField
            label={t("settings.autoStart")}
            checked={autoStart}
            onCheckedChange={setAutoStart}
          />
          <p className="text-xs text-muted-foreground">
            {t("settings.autoStartHint")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            <SaveIcon data-icon="inline-start" />
            {t("settings.saveSettings")}
          </Button>
          <span className="text-xs text-muted-foreground">
            {t("settings.updatedAt", {
              time: formatTime(document.updated_at),
            })}
          </span>
        </div>
      </CardContent>
    </Card>
  )
}

export function ShortcutsSection() {
  const { document, patch } = useSettingsDocument()
  if (!document) {
    return <SettingsLoading />
  }
  return (
    <ShortcutsForm
      key={document.updated_at}
      document={document}
      onPatch={patch}
    />
  )
}

/**
 * 快捷键设置：命令面板风格的列表 + 按键芯片展示，点击行进入录制，
 * 按下组合键即完成输入（Esc 取消）。状态只存「自定义覆盖」，
 * 空值表示跟随默认；展示时用默认值补齐。
 */
function ShortcutsForm({
  document,
  onPatch,
}: {
  document: SettingsDocument
  onPatch: (body: SettingsPatchBody) => Promise<SettingsDocument>
}) {
  const { t } = useTranslation()
  const [overrides, setOverrides] = useState<
    Partial<Record<ShortcutAction, string>>
  >(() => ({ ...document.shortcuts }))
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  // 录制中按住的修饰键，实时渲染成按键芯片。
  const [held, setHeld] = useState<string[]>([])

  // 录制期间在 window 捕获阶段拦截按键：既避免触发命令面板（⌘K）等
  // 应用快捷键，也让组合键到不了表单输入框。Esc 取消。
  useEffect(() => {
    if (!recording) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === "Escape") {
        setRecording(null)
        setHeld([])
        return
      }
      const accelerator = acceleratorFromEvent(event, isMacOs)
      if (accelerator) {
        setOverrides((current) => ({ ...current, [recording]: accelerator }))
        setRecording(null)
        setHeld([])
        return
      }
      // 修饰键：只更新按住提示，等待完成键。
      setHeld(modifierTokens(event, isMacOs))
    }
    const onKeyUp = (event: KeyboardEvent) => {
      setHeld(modifierTokens(event, isMacOs))
    }
    window.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("keyup", onKeyUp, true)
    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("keyup", onKeyUp, true)
    }
  }, [recording])

  const startRecording = (action: ShortcutAction) => {
    setHeld([])
    // 再点一次同一行 = 取消录制。
    setRecording((current) => (current === action ? null : action))
  }

  const resetShortcut = (action: ShortcutAction) =>
    setOverrides((current) => ({ ...current, [action]: "" }))

  const save = async () => {
    const body: Partial<Record<ShortcutAction, string>> = {}
    for (const action of SHORTCUT_ACTIONS) {
      body[action] = (overrides[action] ?? "").trim() || ""
    }
    try {
      await onPatch({ shortcuts: body })
      toast.success(t("settings.shortcutsSaved"))
    } catch {
      // call() 已经弹出错误提示。
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.shortcutsTitle")}</CardTitle>
        <CardDescription>{t("settings.shortcutsDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Command className="ring-1 ring-foreground/10">
          <CommandList>
            <CommandGroup>
              {SHORTCUT_ACTIONS.map((action) => {
                const Icon = ACTION_ICONS[action]
                const override = overrides[action] ?? ""
                const effective = override || DEFAULT_SHORTCUTS[action]
                return (
                  <CommandItem
                    key={action}
                    value={action}
                    onSelect={() => startRecording(action)}
                    className={cn(
                      recording === action && "bg-muted text-foreground"
                    )}
                  >
                    <Icon className="text-muted-foreground" />
                    <span className="flex-1 truncate">
                      {t(`settings.shortcutActions.${action}`)}
                    </span>
                    {recording === action ? (
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {held.length > 0 ? (
                          <KbdGroup>
                            {held.map((token) => (
                              <Kbd key={token}>{token}</Kbd>
                            ))}
                          </KbdGroup>
                        ) : null}
                        {t("settings.shortcutRecording")}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5">
                        {override ? null : (
                          <Badge
                            variant="outline"
                            className="font-normal text-muted-foreground"
                          >
                            {t("settings.shortcutDefault")}
                          </Badge>
                        )}
                        <KbdGroup>
                          {acceleratorChips(effective, isMacOs).map((token) => (
                            <Kbd key={token}>{token}</Kbd>
                          ))}
                        </KbdGroup>
                        {override ? (
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t("settings.shortcutReset")}
                            title={t("settings.shortcutReset")}
                            onClick={(event) => {
                              event.stopPropagation()
                              resetShortcut(action)
                            }}
                          >
                            <RotateCcwIcon />
                          </Button>
                        ) : null}
                      </span>
                    )}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => void save()}>
            <SaveIcon data-icon="inline-start" />
            {t("settings.saveShortcuts")}
          </Button>
          <span className="text-xs text-muted-foreground">
            {t("settings.updatedAt", { time: formatTime(document.updated_at) })}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("settings.shortcutsHint")}
        </p>
      </CardContent>
    </Card>
  )
}

export function RuntimeSection() {
  const { document } = useSettingsDocument()
  if (!document) {
    return <SettingsLoading />
  }
  return <RuntimeForm key={document.updated_at} document={document} />
}

function RuntimeForm({ document }: { document: SettingsDocument }) {
  const { t } = useTranslation()

  // rclone 可执行文件的选择与下载在「rclone 二进制」分区，这里只读展示。
  const cliFacts = (
    [
      ["rclone_bin", document.rclone_bin ?? t("settings.unset")],
      ["rclone_config", document.rclone_config ?? t("settings.unset")],
      ["rclone_rc_url", document.rclone_rc_url ?? t("settings.unset")],
      ["workspace_path", document.workspace_path ?? t("settings.default")],
    ] as const
  ).map(([label, value]) => ({ label, value }))

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.cliTitle")}</CardTitle>
        <CardDescription>{t("settings.cliDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 sm:grid-cols-2">
          {cliFacts.map((fact) => (
            <div
              key={fact.label}
              className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/50 px-3 py-2"
            >
              <dt className="text-xs text-muted-foreground">{fact.label}</dt>
              <dd className="truncate font-mono text-sm" title={fact.value}>
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}
