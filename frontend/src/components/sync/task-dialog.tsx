import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  ArrowDownIcon,
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  FolderSyncIcon,
} from "lucide-react"

import { WarningNote } from "@/components/common/notes"
import { SelectField } from "@/components/common/select-field"
import { SwitchField } from "@/components/common/switch-field"
import { Collapse } from "@/components/motion/reveal"
import { EndpointEditor } from "@/components/sync/endpoint-editor"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "cn"
import {
  endpointValid,
  filtersPayload,
  initialFormFor,
  linesToPatterns,
  onceAtDate,
  schedulePayload,
  tuningPayload,
  valueToEndpoint,
  type FormState,
  type Mode,
  type OneWayOperation,
  type ScheduleChoice,
} from "@/lib/sync/task-form-model"
import type { RemoteInfo, SyncTask } from "@/lib/types"
import { useSyncStore } from "@/stores/sync-store"

/**
 * 新建 / 编辑同步任务。源和目标并排成主视觉，中间用流向图标连接；
 * 名称与运行方式在上方，限速 / 计划分列，高级选项折叠收纳。
 * 表单状态在 Dialog 内容挂载时按 task 初始化（key 保证每次打开都重置）。
 */
export function TaskDialog({
  open,
  onOpenChange,
  task,
  remotes,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  task: SyncTask | null
  remotes: RemoteInfo[]
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[min(96vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <TaskForm
          key={`${open ? "open" : "closed"}-${task?.id ?? "new"}`}
          task={task}
          remotes={remotes}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function TaskForm({
  task,
  remotes,
  onClose,
}: {
  task: SyncTask | null
  remotes: RemoteInfo[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const createTask = useSyncStore((state) => state.createTask)
  const patchTask = useSyncStore((state) => state.patchTask)
  const [form, setForm] = useState<FormState>(() => initialFormFor(task))
  const [submitting, setSubmitting] = useState(false)
  // 用户改过的字段：校验标红只对这些字段生效，弹窗刚打开时表单为空，
  // 不该满屏报错（其他字段还没轮到用户操作）。
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  // 「单次时刻已过期」只能在提交时判定（Date.now 不可在渲染期调用），
  // 改动日期/时分后清除，等下次提交再判。
  const [scheduleAtPast, setScheduleAtPast] = useState(false)

  const update = (patch: Partial<FormState>) => {
    setForm((current) => ({ ...current, ...patch }))
    if (
      "scheduleDate" in patch ||
      "scheduleHour" in patch ||
      "scheduleMinute" in patch
    ) {
      setScheduleAtPast(false)
    }
    setTouched((current) => {
      const merged = { ...current }
      let changed = false
      for (const key of Object.keys(patch)) {
        if (!merged[key]) {
          merged[key] = true
          changed = true
        }
      }
      return changed ? merged : current
    })
  }

  // 高级选项折叠加号：过滤规则数 + 运行参数覆盖项数，>0 时在标题上展示。
  const advancedCount = useMemo(() => {
    const tuning = tuningPayload(form)
    const tuningOverrides =
      tuning === null
        ? 0
        : (tuning.transfers !== undefined ? 1 : 0) +
          (tuning.checkers !== undefined ? 1 : 0) +
          (tuning.max_delete !== undefined ? 1 : 0) +
          (tuning.size_only ? 1 : 0) +
          (tuning.no_traverse ? 1 : 0) +
          (tuning.ignore_existing ? 1 : 0) +
          (tuning.immutable ? 1 : 0)
    return (
      linesToPatterns(form.includeText).length +
      linesToPatterns(form.excludeText).length +
      (form.minSize.trim() === "" ? 0 : 1) +
      (form.maxSize.trim() === "" ? 0 : 1) +
      tuningOverrides
    )
  }, [form])

  const hasFilters = useMemo(
    () =>
      linesToPatterns(form.includeText).length > 0 ||
      linesToPatterns(form.excludeText).length > 0 ||
      form.minSize.trim() !== "" ||
      form.maxSize.trim() !== "",
    [form]
  )

  // 逐项校验分两层：valid 用原始值决定按钮可用性；错误提示（字段标红 +
  // 底部汇总）只在该字段被改过之后出现，避免弹窗刚打开就满屏报错。
  const nameEmpty = form.name.trim() === ""
  const sourceBroken = !endpointValid(form.source)
  const targetBroken = !endpointValid(form.target)
  const cronMissing = form.schedule === "cron" && form.cron.trim() === ""
  const filtersInvalid = form.mode === "two_way" && hasFilters
  const scheduleAtMissing =
    form.schedule === "once" && onceAtDate(form) === null
  const nameInvalid = nameEmpty && Boolean(touched.name)
  const sourceInvalid = sourceBroken && Boolean(touched.source)
  const targetInvalid = targetBroken && Boolean(touched.target)
  const cronInvalid = cronMissing && Boolean(touched.cron)
  const scheduleAtInvalid = scheduleAtMissing && Boolean(touched.scheduleDate)
  const scheduleAtShown = scheduleAtInvalid || scheduleAtPast
  const valid =
    !nameEmpty &&
    !sourceBroken &&
    !targetBroken &&
    !cronMissing &&
    !filtersInvalid &&
    !scheduleAtMissing

  const errors = [
    nameInvalid ? t("sync.nameRequired") : null,
    sourceInvalid ? `${t("sync.source")}：${t("sync.endpointInvalid")}` : null,
    targetInvalid ? `${t("sync.target")}：${t("sync.endpointInvalid")}` : null,
    cronInvalid ? t("sync.cronRequired") : null,
    scheduleAtInvalid || scheduleAtPast ? t("sync.scheduleAtFuture") : null,
    filtersInvalid ? t("sync.filtersBisyncHint") : null,
  ].filter((error): error is string => error !== null)

  const submit = async () => {
    if (!valid || submitting) {
      return
    }
    if (
      form.schedule === "once" &&
      (onceAtDate(form)?.getTime() ?? 0) <= Date.now()
    ) {
      setScheduleAtPast(true)
      return
    }
    setSubmitting(true)
    const operation: SyncTask["operation"] =
      form.mode === "two_way" ? "bisync" : form.operation
    const values = {
      name: form.name.trim(),
      source: valueToEndpoint(form.source),
      target: valueToEndpoint(form.target),
      operation,
      bw_limit: form.bwLimit.trim(),
      max_transfer: form.maxTransfer.trim(),
      filters: filtersPayload(form),
      tuning: tuningPayload(form),
      checksum: form.checksum,
      schedule: schedulePayload(form),
      enabled: form.enabled,
    }
    const result = task
      ? await patchTask(task.id, values)
      : await createTask(values)
    setSubmitting(false)
    if (result) {
      onClose()
    }
  }

  const operationOptions = [
    { value: "sync" as const, label: t("sync.opSync") },
    { value: "copy" as const, label: t("sync.opCopy") },
    { value: "move" as const, label: t("sync.opMove") },
  ]

  const scheduleOptions = [
    { value: "manual" as const, label: t("sync.scheduleManual") },
    { value: "once" as const, label: t("sync.scheduleOnce") },
    { value: "hourly" as const, label: t("sync.scheduleHourly") },
    { value: "daily" as const, label: t("sync.scheduleDaily") },
    { value: "weekly" as const, label: t("sync.scheduleWeekly") },
    { value: "monthly" as const, label: t("sync.scheduleMonthly") },
    { value: "cron" as const, label: t("sync.scheduleCron") },
  ]
  // hourly 的分钟下拉（0-59）与 monthly 的日期下拉（1-28）：值域固定，
  // 用下拉框而不是自由输入，避免把非法值送到后端。
  const minuteOptions = useMemo(
    () =>
      Array.from({ length: 60 }, (_, value) => ({
        value: String(value),
        label: String(value).padStart(2, "0"),
      })),
    []
  )
  const monthDayOptions = useMemo(
    () =>
      Array.from({ length: 28 }, (_, index) => ({
        value: String(index + 1),
        label: String(index + 1),
      })),
    []
  )
  // 小时 / 秒下拉：与分钟一样用固定值域的选项，避免自由输入把非法值送到后端。
  const hourOptions = useMemo(
    () =>
      Array.from({ length: 24 }, (_, value) => ({
        value: String(value),
        label: String(value).padStart(2, "0"),
      })),
    []
  )
  const secondOptions = useMemo(
    () =>
      Array.from({ length: 60 }, (_, value) => ({
        value: String(value),
        label: String(value).padStart(2, "0"),
      })),
    []
  )
  const weekdayOptions = useMemo(
    () =>
      [0, 1, 2, 3, 4, 5, 6].map((value) => ({
        value: String(value),
        label: t(`sync.weekday${value}`),
      })),
    [t]
  )

  return (
    <>
      <DialogHeader className="shrink-0 border-b bg-muted/25 px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
            <FolderSyncIcon className="size-4.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-base">
              {task ? t("sync.editTask") : t("sync.newTask")}
            </DialogTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("sync.dialogHint")}
            </p>
          </div>
        </div>
      </DialogHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="flex flex-col gap-4">
          {/* 名称与运行方式 */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sync-task-name">{t("sync.taskName")}</Label>
              <Input
                id="sync-task-name"
                className={cn(nameInvalid && "border-destructive")}
                value={form.name}
                maxLength={100}
                placeholder={t("sync.taskNamePlaceholder")}
                onChange={(event) => update({ name: event.target.value })}
              />
              {nameInvalid ? (
                <p className="text-[11px] text-destructive">
                  {t("sync.nameRequired")}
                </p>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField<Mode>
                label={t("sync.mode")}
                value={form.mode}
                options={[
                  { value: "one_way", label: t("sync.modeOneWay") },
                  { value: "two_way", label: t("sync.modeTwoWay") },
                ]}
                onChange={(value) => update({ mode: value })}
              />
              {form.mode === "one_way" ? (
                <SelectField<OneWayOperation>
                  label={t("sync.operation")}
                  value={form.operation}
                  options={operationOptions}
                  onChange={(value) => update({ operation: value })}
                />
              ) : (
                <div className="flex flex-col gap-1.5">
                  <Label>{t("sync.operation")}</Label>
                  <p className="flex min-h-9 items-center rounded-lg bg-muted px-2.5 text-sm text-muted-foreground">
                    {t("sync.opBisync")}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 源 / 目标并排，中间是流向 */}
          <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_2.75rem_minmax(0,1fr)] lg:items-stretch">
            <EndpointEditor
              variant="source"
              label={t("sync.source")}
              value={form.source}
              remotes={remotes}
              invalid={sourceInvalid}
              onChange={(value) => update({ source: value })}
            />
            <div className="flex items-center justify-center text-muted-foreground lg:flex-col lg:gap-1.5">
              <span className="grid size-9 place-items-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/20">
                {form.mode === "two_way" ? (
                  <ArrowLeftRightIcon className="size-4" aria-hidden />
                ) : (
                  <ArrowRightIcon className="size-4" aria-hidden />
                )}
              </span>
              <span className="hidden text-center text-[11px] leading-tight text-muted-foreground lg:block">
                {form.mode === "two_way"
                  ? t("sync.modeTwoWay")
                  : t("sync.modeOneWay")}
              </span>
              <ArrowDownIcon className="size-4 lg:hidden" aria-hidden />
            </div>
            <EndpointEditor
              variant="target"
              label={t("sync.target")}
              value={form.target}
              remotes={remotes}
              invalid={targetInvalid}
              onChange={(value) => update({ target: value })}
            />
          </div>

          {form.mode === "two_way" ? (
            <WarningNote>{t("sync.bisyncHint")}</WarningNote>
          ) : form.operation === "sync" ? (
            <WarningNote>{t("sync.opSyncHint")}</WarningNote>
          ) : form.operation === "move" ? (
            <WarningNote>{t("sync.opMoveHint")}</WarningNote>
          ) : null}

          {/* 传输参数与计划分列 */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-3.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("sync.transferTitle")}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sync-bw-limit">{t("sync.bwLimit")}</Label>
                  <Input
                    id="sync-bw-limit"
                    value={form.bwLimit}
                    placeholder={t("sync.bwLimitPlaceholder")}
                    onChange={(event) =>
                      update({ bwLimit: event.target.value })
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("sync.bwLimitHint")}
                  </p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sync-max-transfer">
                    {t("sync.maxTransfer")}
                  </Label>
                  <Input
                    id="sync-max-transfer"
                    value={form.maxTransfer}
                    placeholder={t("sync.maxTransferPlaceholder")}
                    onChange={(event) =>
                      update({ maxTransfer: event.target.value })
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("sync.maxTransferHint")}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-3.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("sync.scheduleTitle")}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField<ScheduleChoice>
                  label={t("sync.schedule")}
                  value={form.schedule}
                  options={scheduleOptions}
                  onChange={(value) => update({ schedule: value })}
                />
                {form.schedule === "cron" ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-cron">{t("sync.cronExpr")}</Label>
                    <Input
                      id="sync-cron"
                      className={cn(cronInvalid && "border-destructive")}
                      value={form.cron}
                      placeholder="0 */6 * * *"
                      onChange={(event) => update({ cron: event.target.value })}
                    />
                    {cronInvalid ? (
                      <p className="text-[11px] text-destructive">
                        {t("sync.cronRequired")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {form.schedule === "once" ? (
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-schedule-date">
                      {t("sync.scheduleDate")}
                    </Label>
                    <Input
                      id="sync-schedule-date"
                      type="date"
                      className={cn(scheduleAtShown && "border-destructive")}
                      value={form.scheduleDate}
                      onChange={(event) =>
                        update({ scheduleDate: event.target.value })
                      }
                    />
                    {scheduleAtShown ? (
                      <p className="text-[11px] text-destructive">
                        {t("sync.scheduleAtFuture")}
                      </p>
                    ) : null}
                  </div>
                  <SelectField<string>
                    label={t("sync.scheduleHour")}
                    value={form.scheduleHour}
                    options={hourOptions}
                    onChange={(value) => update({ scheduleHour: value })}
                  />
                  <SelectField<string>
                    label={t("sync.scheduleMinute")}
                    value={form.scheduleMinute}
                    options={minuteOptions}
                    onChange={(value) => update({ scheduleMinute: value })}
                  />
                </div>
              ) : null}
              {form.schedule === "hourly" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <SelectField<string>
                    label={t("sync.scheduleMinute")}
                    value={form.scheduleMinute}
                    options={minuteOptions}
                    onChange={(value) => update({ scheduleMinute: value })}
                  />
                  <SelectField<string>
                    label={t("sync.scheduleSecond")}
                    value={form.scheduleSecond}
                    options={secondOptions}
                    onChange={(value) => update({ scheduleSecond: value })}
                  />
                </div>
              ) : null}
              {form.schedule === "daily" ||
              form.schedule === "weekly" ||
              form.schedule === "monthly" ? (
                <div className="grid gap-4 sm:grid-cols-3">
                  <SelectField<string>
                    label={t("sync.scheduleHour")}
                    value={form.scheduleHour}
                    options={hourOptions}
                    onChange={(value) => update({ scheduleHour: value })}
                  />
                  <SelectField<string>
                    label={t("sync.scheduleMinute")}
                    value={form.scheduleMinute}
                    options={minuteOptions}
                    onChange={(value) => update({ scheduleMinute: value })}
                  />
                  <SelectField<string>
                    label={t("sync.scheduleSecond")}
                    value={form.scheduleSecond}
                    options={secondOptions}
                    onChange={(value) => update({ scheduleSecond: value })}
                  />
                  {form.schedule === "weekly" ? (
                    <SelectField<string>
                      label={t("sync.scheduleWeekday")}
                      value={form.scheduleWeekday}
                      options={weekdayOptions}
                      onChange={(value) => update({ scheduleWeekday: value })}
                    />
                  ) : null}
                  {form.schedule === "monthly" ? (
                    <SelectField<string>
                      label={t("sync.scheduleMonthDay")}
                      value={form.scheduleMonthDay}
                      options={monthDayOptions}
                      onChange={(value) => update({ scheduleMonthDay: value })}
                    />
                  ) : null}
                </div>
              ) : null}
              <SwitchField
                label={t("sync.enabled")}
                checked={form.enabled}
                onCheckedChange={(checked) => update({ enabled: checked })}
              />
            </div>
          </div>

          {/* 高级选项 */}
          <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-3.5">
            <button
              type="button"
              className="flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              onClick={() => update({ advancedOpen: !form.advancedOpen })}
              aria-expanded={form.advancedOpen}
            >
              <ChevronDownIcon
                className={cn(
                  "size-4 shrink-0 transition-transform",
                  form.advancedOpen && "rotate-180"
                )}
                aria-hidden
              />
              {t("sync.advanced")}
              {advancedCount > 0 ? (
                <Badge variant="secondary" className="font-normal">
                  {t("sync.filtersActive", { count: advancedCount })}
                </Badge>
              ) : null}
            </button>
            <Collapse open={form.advancedOpen}>
              <div className="flex flex-col gap-4 pt-1">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-include">{t("sync.include")}</Label>
                    <Textarea
                      id="sync-include"
                      className="min-h-20 font-mono text-xs"
                      value={form.includeText}
                      placeholder={"photos/**\n**/*.jpg"}
                      onChange={(event) =>
                        update({ includeText: event.target.value })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("sync.includeHint")}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-exclude">{t("sync.exclude")}</Label>
                    <Textarea
                      id="sync-exclude"
                      className="min-h-20 font-mono text-xs"
                      value={form.excludeText}
                      placeholder={"**/*.tmp\n.cache/**"}
                      onChange={(event) =>
                        update({ excludeText: event.target.value })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("sync.excludeHint")}
                    </p>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-min-size">{t("sync.minSize")}</Label>
                    <Input
                      id="sync-min-size"
                      value={form.minSize}
                      placeholder="1M"
                      onChange={(event) =>
                        update({ minSize: event.target.value })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-max-size">{t("sync.maxSize")}</Label>
                    <Input
                      id="sync-max-size"
                      value={form.maxSize}
                      placeholder="2GiB"
                      onChange={(event) =>
                        update({ maxSize: event.target.value })
                      }
                    />
                  </div>
                </div>
                {filtersInvalid ? (
                  <WarningNote>{t("sync.filtersBisyncHint")}</WarningNote>
                ) : null}
                <SwitchField
                  label={t("sync.checksum")}
                  checked={form.checksum}
                  onCheckedChange={(checked) => update({ checksum: checked })}
                />
                <p className="text-xs text-muted-foreground">
                  {t("sync.checksumHint")}
                </p>
                <Separator />
                <p className="text-xs font-medium text-muted-foreground">
                  {t("sync.tuningTitle")}
                </p>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-transfers">
                      {t("sync.transfers")}
                    </Label>
                    <Input
                      id="sync-transfers"
                      inputMode="numeric"
                      value={form.transfers}
                      placeholder="4"
                      onChange={(event) =>
                        update({ transfers: event.target.value })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("sync.transfersHint")}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-checkers">{t("sync.checkers")}</Label>
                    <Input
                      id="sync-checkers"
                      inputMode="numeric"
                      value={form.checkers}
                      placeholder="8"
                      onChange={(event) =>
                        update({ checkers: event.target.value })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("sync.checkersHint")}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sync-max-delete">
                      {t("sync.maxDelete")}
                    </Label>
                    <Input
                      id="sync-max-delete"
                      inputMode="numeric"
                      value={form.maxDelete}
                      placeholder={t("sync.maxDeletePlaceholder")}
                      onChange={(event) =>
                        update({ maxDelete: event.target.value })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("sync.maxDeleteHint")}
                    </p>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <SwitchField
                    label={t("sync.sizeOnly")}
                    checked={form.sizeOnly}
                    onCheckedChange={(checked) => update({ sizeOnly: checked })}
                  />
                  <SwitchField
                    label={t("sync.noTraverse")}
                    checked={form.noTraverse}
                    onCheckedChange={(checked) =>
                      update({ noTraverse: checked })
                    }
                  />
                  <SwitchField
                    label={t("sync.ignoreExisting")}
                    checked={form.ignoreExisting}
                    onCheckedChange={(checked) =>
                      update({ ignoreExisting: checked })
                    }
                  />
                  <SwitchField
                    label={t("sync.immutable")}
                    checked={form.immutable}
                    onCheckedChange={(checked) =>
                      update({ immutable: checked })
                    }
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("sync.tuningHint")}
                </p>
              </div>
            </Collapse>
          </div>
        </div>
      </div>

      <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t bg-muted/40 px-5 py-3">
        {errors.length > 0 ? (
          <span className="mr-auto flex min-w-0 items-center gap-1.5 text-[11px] text-destructive">
            <CircleAlertIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{errors[0]}</span>
          </span>
        ) : null}
        <DialogClose render={<Button variant="outline" />}>
          {t("common.cancel")}
        </DialogClose>
        <Button disabled={!valid || submitting} onClick={() => void submit()}>
          {task ? t("common.save") : t("common.create")}
        </Button>
      </DialogFooter>
    </>
  )
}
