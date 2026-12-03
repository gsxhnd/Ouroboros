import { useState } from "react"
import { useTranslation } from "react-i18next"
import { FlaskConicalIcon, RefreshCcwIcon, SaveIcon } from "lucide-react"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SwitchField } from "@/components/common/switch-field"
import { call } from "@/lib/http/client"
import { useSettingsDocument } from "@/hooks/use-settings"
import type { SettingsPatchBody } from "@/lib/types"

/**
 * 任务结果通知分区：把同步任务的失败（可选成功）以 JSON webhook 形式
 * POST 到用户配置的 URL，兼容 Gotify / ntfy / 企业机器人等常见接收端。
 * 「发送测试」用当前表单里的配置先保存再试发，避免测试的是旧配置。
 */
export function NotificationSection() {
  const { document, load, patch } = useSettingsDocument()
  if (!document) {
    return <SettingsLoadingStub />
  }
  return (
    <NotificationForm
      key={document.updated_at}
      document={document}
      onReload={() => void load()}
      onPatch={patch}
    />
  )
}

function SettingsLoadingStub() {
  const { t } = useTranslation()
  return (
    <Card>
      <CardContent className="text-sm text-muted-foreground">
        {t("settings.loading")}
      </CardContent>
    </Card>
  )
}

function NotificationForm({
  document,
  onReload,
  onPatch,
}: {
  document: NonNullable<ReturnType<typeof useSettingsDocument>["document"]>
  onReload: () => void
  onPatch: (body: SettingsPatchBody) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [enabled, setEnabled] = useState(
    document.notifications?.enabled ?? false
  )
  const [url, setUrl] = useState(document.notifications?.url ?? "")
  const [onSuccess, setOnSuccess] = useState(
    document.notifications?.on_success ?? false
  )
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  const currentConfig = () => ({
    enabled,
    url: url.trim(),
    on_success: onSuccess,
  })

  const save = async () => {
    setSaving(true)
    try {
      await onPatch({ notifications: currentConfig() })
      toast.success(t("settings.saved"))
    } catch {
      // call() 已经弹出错误提示。
    } finally {
      setSaving(false)
    }
  }

  const sendTest = async () => {
    setTesting(true)
    try {
      await onPatch({ notifications: currentConfig() })
      await call("/api/settings/notifications/test", { method: "POST" })
      toast.success(t("settings.notificationTestSent"))
    } catch {
      // call() 已经弹出错误提示。
    } finally {
      setTesting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.notificationTitle")}</CardTitle>
        <CardDescription>
          {t("settings.notificationDescription")}
        </CardDescription>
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
        <SwitchField
          label={t("settings.notificationEnabled")}
          checked={enabled}
          onCheckedChange={setEnabled}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-notify-url">
            {t("settings.notificationUrl")}
          </Label>
          <Input
            id="settings-notify-url"
            className="font-mono"
            placeholder="https://ntfy.example.com/backup-topic"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("settings.notificationUrlHint")}
          </p>
        </div>
        <SwitchField
          label={t("settings.notificationOnSuccess")}
          checked={onSuccess}
          onCheckedChange={setOnSuccess}
        />
        <p className="text-xs text-muted-foreground">
          {t("settings.notificationPayloadHint")}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            <SaveIcon data-icon="inline-start" />
            {t("settings.saveSettings")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={testing || !enabled || url.trim() === ""}
            onClick={() => void sendTest()}
          >
            <FlaskConicalIcon data-icon="inline-start" />
            {t("settings.notificationTest")}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
