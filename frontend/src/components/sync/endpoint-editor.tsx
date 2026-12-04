import { useTranslation } from "react-i18next"
import { FolderInputIcon, FolderOutputIcon } from "lucide-react"

import { LocalPathField } from "@/components/common/local-path-field"
import { SelectField } from "@/components/common/select-field"
import { Input } from "@/components/ui/input"
import type { EndpointValue } from "@/lib/sync/task-form-model"
import type { RemoteInfo } from "@/lib/types"
import { cn } from "cn"

/**
 * 单个端点：本地绝对目录，或 remote + 可选子路径。
 * source / target 各自成卡并带方向色，切换类型时清空另一套字段，
 * 避免把本地绝对路径误当成 remote 子路径提交。
 */
export function EndpointEditor({
  variant,
  label,
  value,
  remotes,
  onChange,
  invalid = false,
  error,
}: {
  variant: "source" | "target"
  label: string
  value: EndpointValue
  remotes: RemoteInfo[]
  onChange: (value: EndpointValue) => void
  invalid?: boolean
  error?: string
}) {
  const { t } = useTranslation()
  const source = variant === "source"

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border bg-muted/20 p-3.5 transition-colors",
        invalid ? "border-destructive/60 bg-destructive/5" : "border-border/70"
      )}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg ring-1",
            source
              ? "bg-primary/10 text-primary ring-primary/20"
              : "bg-success/10 text-success-foreground ring-success/20"
          )}
        >
          {source ? (
            <FolderInputIcon className="size-4" aria-hidden />
          ) : (
            <FolderOutputIcon className="size-4" aria-hidden />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium">{label}</p>
          <p className="text-[11px] leading-tight text-muted-foreground">
            {source ? t("sync.sourceHint") : t("sync.targetHint")}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <SelectField<"local" | "remote">
          label={t("sync.endpointKind")}
          value={value.kind}
          options={[
            { value: "local", label: t("sync.endpointLocal") },
            { value: "remote", label: t("sync.endpointRemote") },
          ]}
          onChange={(kind) => onChange({ kind, path: "", remote: "" })}
        />
        {value.kind === "local" ? (
          <LocalPathField
            id={`sync-${variant}-path`}
            ariaLabel={label}
            value={value.path}
            placeholder={t("sync.localPathPlaceholder")}
            onChange={(path) => onChange({ ...value, path })}
          />
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <SelectField
              value={value.remote}
              placeholder={t("sync.remoteSelect")}
              options={remotes.map((item) => ({
                value: item.name,
                label: item.type ? `${item.name} · ${item.type}` : item.name,
              }))}
              onChange={(remote) => onChange({ ...value, remote })}
            />
            <Input
              aria-label={t("sync.remotePathPlaceholder")}
              value={value.path}
              placeholder={t("sync.remotePathPlaceholder")}
              onChange={(event) =>
                onChange({ ...value, path: event.target.value })
              }
            />
          </div>
        )}
      </div>

      {invalid ? (
        <p className="text-[11px] leading-tight text-destructive">
          {error ?? t("sync.endpointInvalid")}
        </p>
      ) : null}
    </div>
  )
}
