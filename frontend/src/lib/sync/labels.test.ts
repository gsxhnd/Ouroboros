import assert from "node:assert/strict"
import { test } from "node:test"

import type { JobLocator, SyncTask, TaskEndpoint } from "@/lib/types"

import {
  bisyncNeedsResync,
  endpointLabel,
  isFailureStatus,
  locatorLabel,
  operationLabel,
  scheduleLabel,
  transferActionLabel,
} from "./labels.ts"

const t = (key: string) => key

test("endpointLabel shows remote endpoints as name:path and local ones as the path", () => {
  assert.equal(
    endpointLabel({
      kind: "remote",
      remote: "gdrive",
      path: "a/b",
    } as TaskEndpoint),
    "gdrive:a/b"
  )
  assert.equal(
    endpointLabel({ kind: "remote", remote: "gdrive" } as TaskEndpoint),
    "gdrive:"
  )
  assert.equal(
    endpointLabel({ kind: "local", path: "/data" } as TaskEndpoint),
    "/data"
  )
  assert.equal(endpointLabel({ kind: "local" } as TaskEndpoint), "")
})

test("operationLabel maps each operation, and an unknown one to the mirror-sync label", () => {
  assert.equal(operationLabel({ operation: "copy" }, t), "sync.opCopy")
  assert.equal(operationLabel({ operation: "move" }, t), "sync.opMove")
  assert.equal(operationLabel({ operation: "bisync" }, t), "sync.opBisync")
  assert.equal(operationLabel({ operation: "sync" }, t), "sync.opSync")
  assert.equal(operationLabel({ operation: "something-new" }, t), "sync.opSync")
})

test("scheduleLabel distinguishes manual, cron and presets", () => {
  const at = (schedule: unknown) =>
    scheduleLabel({ schedule } as Pick<SyncTask, "schedule">, t)
  assert.equal(at(undefined), "sync.scheduleManual")
  assert.equal(
    at({ enabled: false, mode: "preset", preset: "daily" }),
    "sync.scheduleManual"
  )
  assert.equal(
    at({ enabled: true, mode: "cron", cron: "0 3 * * *" }),
    "sync.scheduleCron · 0 3 * * *"
  )
  assert.equal(
    at({ enabled: true, mode: "preset", preset: "hourly" }),
    "sync.scheduleHourlyAt"
  )
  assert.equal(
    at({ enabled: true, mode: "preset", preset: "weekly" }),
    "sync.scheduleWeeklyAt"
  )
  assert.equal(
    at({ enabled: true, mode: "preset", preset: "monthly" }),
    "sync.scheduleMonthlyAt"
  )
  assert.equal(
    at({ enabled: true, mode: "preset", preset: "daily" }),
    "sync.scheduleDailyAt"
  )
  assert.equal(
    at({ enabled: true, mode: "once", at: "2027-03-01T00:30:00Z" }),
    "sync.scheduleOnceAt"
  )
})

test("scheduleLabel renders time details and falls back to legacy defaults", () => {
  // 模板 t：返回带占位符的原文，验证替换逻辑。
  const templateT = (key: string) =>
    ({
      "sync.scheduleHourlyAt": "Hourly · :{minute}",
      "sync.scheduleDailyAt": "Daily · {time}",
      "sync.scheduleWeeklyAt": "Weekly · {weekday} {time}",
      "sync.scheduleMonthlyAt": "Monthly · day {day} · {time}",
      "sync.scheduleOnceAt": "Once · {at}",
      "sync.weekday0": "Sun",
      "sync.weekday1": "Mon",
    })[key] ?? key
  const at = (schedule: unknown) =>
    scheduleLabel({ schedule } as Pick<SyncTask, "schedule">, templateT)
  assert.equal(
    at({ enabled: true, mode: "preset", preset: "hourly", minute: 30 }),
    "Hourly · :30"
  )
  assert.equal(
    at({ enabled: true, mode: "preset", preset: "daily", hour: 8, minute: 5 }),
    "Daily · 08:05"
  )
  // 秒非 0 时显示到秒；秒为 0（默认）省略。
  assert.equal(
    at({
      enabled: true,
      mode: "preset",
      preset: "daily",
      hour: 8,
      minute: 5,
      second: 45,
    }),
    "Daily · 08:05:45"
  )
  assert.equal(
    at({
      enabled: true,
      mode: "preset",
      preset: "weekly",
      hour: 8,
      minute: 30,
      weekday: 1,
    }),
    "Weekly · Mon 08:30"
  )
  assert.equal(
    at({
      enabled: true,
      mode: "preset",
      preset: "monthly",
      hour: 8,
      minute: 30,
      month_day: 15,
    }),
    "Monthly · day 15 · 08:30"
  )
  // 旧文档没有细节字段：回退到与后端一致的历史默认值。
  assert.equal(
    at({ enabled: true, mode: "preset", preset: "weekly" }),
    "Weekly · Sun 00:00"
  )
  assert.equal(
    at({ enabled: true, mode: "preset", preset: "monthly" }),
    "Monthly · day 1 · 00:00"
  )
  // 单次计划：显示本地时区的 YYYY-MM-DD HH:mm。
  assert.match(
    at({ enabled: true, mode: "once", at: "2027-03-01T00:30:00Z" }),
    /^Once · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/
  )
  // 非法的 at 原样展示。
  assert.equal(at({ enabled: true, mode: "once", at: "bogus" }), "Once · bogus")
})

test("isFailureStatus covers failure terminal states only", () => {
  assert.equal(isFailureStatus("failed"), true)
  assert.equal(isFailureStatus("partial_failed"), true)
  assert.equal(isFailureStatus("expired"), true)
  assert.equal(isFailureStatus("interrupted"), true)
  assert.equal(isFailureStatus("cancelled"), false)
  assert.equal(isFailureStatus("succeeded"), false)
  assert.equal(isFailureStatus(undefined), false)
})

test("bisyncNeedsResync is true only for a two-way task that has not succeeded yet", () => {
  const need = (operation: string, status?: string) =>
    bisyncNeedsResync({
      operation,
      last_result: status ? { status } : null,
    } as Pick<SyncTask, "operation" | "last_result">)
  assert.equal(need("bisync"), true)
  assert.equal(need("bisync", "failed"), true)
  assert.equal(need("bisync", "succeeded"), false)
  assert.equal(need("sync"), false)
  assert.equal(need("copy", "failed"), false)
})

test("transferActionLabel localizes actions and hides checking", () => {
  assert.equal(transferActionLabel("transferring", t), "sync.changeTransfer")
  assert.equal(transferActionLabel("moving", t), "sync.changeMove")
  assert.equal(transferActionLabel("deleting", t), "sync.changeDelete")
  assert.equal(transferActionLabel("renaming", t), "sync.changeRename")
  assert.equal(transferActionLabel("updating", t), "sync.changeUpdate")
  assert.equal(transferActionLabel("checking", t), null)
  assert.equal(transferActionLabel("custom", t), "custom")
})

test("locatorLabel mirrors the backend's Locator.Display()", () => {
  const label = (locator: Partial<JobLocator>) =>
    locatorLabel(locator as JobLocator)
  assert.equal(
    label({ kind: "remote", fs: "gdrive:", remote: "a/b" }),
    "gdrive:a/b"
  )
  assert.equal(label({ kind: "remote", fs: "gdrive", remote: "a" }), "gdrive:a")
  assert.equal(label({ kind: "local", fs: "/data", remote: "x" }), "/data/x")
  assert.equal(label({ kind: "local", fs: "/data", remote: "" }), "/data")
})
