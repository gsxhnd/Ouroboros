import assert from "node:assert/strict"
import { test } from "node:test"

import type { SyncTask } from "@/lib/types"

import {
  filtersPayload,
  initialFormFor,
  linesToPatterns,
  patternsToLines,
  schedulePayload,
  tuningPayload,
} from "./task-form-model.ts"

test("linesToPatterns splits lines, trims and drops empties and duplicates", () => {
  assert.deepEqual(linesToPatterns("photos/**\n\n  docs/*  \nphotos/**"), [
    "photos/**",
    "docs/*",
  ])
  assert.deepEqual(linesToPatterns("  \r\n\t"), [])
  assert.deepEqual(linesToPatterns(""), [])
})

test("patternsToLines joins filters back into one-per-line text", () => {
  assert.equal(patternsToLines(["a", "b"]), "a\nb")
  assert.equal(patternsToLines(undefined), "")
  assert.equal(patternsToLines([]), "")
})

test("filtersPayload returns null when nothing is configured", () => {
  assert.equal(
    filtersPayload({
      includeText: "",
      excludeText: "  ",
      minSize: "",
      maxSize: "",
    }),
    null
  )
})

test("filtersPayload collects rules and omits empty fields", () => {
  const payload = filtersPayload({
    includeText: "photos/**\ncache/**",
    excludeText: "*.tmp",
    minSize: " 10M ",
    maxSize: "",
  })
  assert.deepEqual(payload, {
    include: ["photos/**", "cache/**"],
    exclude: ["*.tmp"],
    min_size: "10M",
    max_size: undefined,
  })
})

test("initialFormFor prefills filters and checksum from the task", () => {
  const task = {
    name: "backup",
    operation: "copy",
    source: { kind: "local", path: "/a" },
    target: { kind: "remote", remote: "disk", path: "b" },
    bw_limit: "10M",
    max_transfer: "1GiB",
    filters: { include: ["x/**"], exclude: [], min_size: "1M" },
    checksum: true,
    schedule: {
      mode: "preset",
      preset: "daily",
      timezone: "UTC",
      enabled: true,
    },
    enabled: true,
    destructive: false,
    impact: "",
  } as unknown as SyncTask
  const form = initialFormFor(task)
  assert.equal(form.includeText, "x/**")
  assert.equal(form.excludeText, "")
  assert.equal(form.minSize, "1M")
  assert.equal(form.maxSize, "")
  assert.equal(form.checksum, true)
  // 折叠区默认收起，不随服务端状态变化。
  assert.equal(form.advancedOpen, false)
})

test("initialFormFor starts an empty form for new tasks", () => {
  const form = initialFormFor(null)
  assert.equal(form.includeText, "")
  assert.equal(form.checksum, false)
  assert.equal(form.advancedOpen, false)
  assert.equal(filtersPayload(form), null)
})

test("tuningPayload returns null when everything is default", () => {
  assert.equal(
    tuningPayload({
      transfers: "",
      checkers: "",
      maxDelete: "",
      sizeOnly: false,
      noTraverse: false,
      ignoreExisting: false,
      immutable: false,
    }),
    null
  )
})

test("tuningPayload keeps numeric overrides and flags", () => {
  const payload = tuningPayload({
    transfers: " 2 ",
    checkers: "",
    maxDelete: "100",
    sizeOnly: true,
    noTraverse: false,
    ignoreExisting: true,
    immutable: false,
  })
  assert.deepEqual(payload, {
    transfers: 2,
    checkers: undefined,
    max_delete: 100,
    size_only: true,
    no_traverse: false,
    ignore_existing: true,
    immutable: false,
  })
})

test("tuningPayload rejects non-numeric or zero counts", () => {
  assert.equal(
    tuningPayload({
      transfers: "abc",
      checkers: "0",
      maxDelete: "2.5",
      sizeOnly: false,
      noTraverse: false,
      ignoreExisting: false,
      immutable: false,
    }),
    null
  )
})

test("initialFormFor prefills tuning overrides from the task", () => {
  const task = {
    name: "tuned",
    operation: "copy",
    source: { kind: "local", path: "/a" },
    target: { kind: "local", path: "/b" },
    tuning: {
      transfers: 8,
      max_delete: 50,
      immutable: true,
    },
    schedule: {
      mode: "preset",
      preset: "daily",
      timezone: "UTC",
      enabled: false,
    },
    enabled: true,
    destructive: false,
    impact: "",
  } as unknown as SyncTask
  const form = initialFormFor(task)
  assert.equal(form.transfers, "8")
  assert.equal(form.checkers, "")
  assert.equal(form.maxDelete, "50")
  assert.equal(form.immutable, true)
  assert.equal(form.sizeOnly, false)
})

test("schedulePayload expands each preset into time details", () => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  const base = {
    cron: "",
    scheduleSecond: "0",
    scheduleMinute: "0",
    scheduleHour: "0",
    scheduleWeekday: "0",
    scheduleMonthDay: "1",
    scheduleDate: "",
  }
  assert.deepEqual(
    schedulePayload({
      ...base,
      schedule: "hourly",
      scheduleMinute: "30",
      scheduleSecond: "45",
    }),
    {
      mode: "preset",
      preset: "hourly",
      second: 45,
      minute: 30,
      timezone: tz,
      enabled: true,
    }
  )
  assert.deepEqual(
    schedulePayload({
      ...base,
      schedule: "daily",
      scheduleHour: "8",
      scheduleMinute: "30",
    }),
    {
      mode: "preset",
      preset: "daily",
      second: 0,
      minute: 30,
      hour: 8,
      timezone: tz,
      enabled: true,
    }
  )
  assert.deepEqual(
    schedulePayload({
      ...base,
      schedule: "weekly",
      scheduleHour: "9",
      scheduleMinute: "5",
      scheduleWeekday: "1",
    }),
    {
      mode: "preset",
      preset: "weekly",
      second: 0,
      minute: 5,
      hour: 9,
      weekday: 1,
      timezone: tz,
      enabled: true,
    }
  )
  assert.deepEqual(
    schedulePayload({
      ...base,
      schedule: "monthly",
      scheduleHour: "23",
      scheduleMinute: "59",
      scheduleMonthDay: "28",
    }),
    {
      mode: "preset",
      preset: "monthly",
      second: 0,
      minute: 59,
      hour: 23,
      month_day: 28,
      timezone: tz,
      enabled: true,
    }
  )
})

test("schedulePayload builds an absolute instant for once schedules", () => {
  const base = {
    cron: "",
    scheduleSecond: "0",
    scheduleMinute: "0",
    scheduleHour: "0",
    scheduleWeekday: "0",
    scheduleMonthDay: "1",
    scheduleDate: "",
  }
  const payload = schedulePayload({
    ...base,
    schedule: "once",
    scheduleDate: "2027-03-01",
    scheduleHour: "8",
    scheduleMinute: "30",
  })
  assert.equal(payload.mode, "once")
  assert.equal(payload.enabled, true)
  // 本地时区的 2027-03-01 08:30 —— 断言用日期分量而不是完整字符串。
  const at = new Date(payload.at ?? "")
  assert.equal(at.getFullYear(), 2027)
  assert.equal(at.getMonth(), 2)
  assert.equal(at.getDate(), 1)
  assert.equal(at.getHours(), 8)
  assert.equal(at.getMinutes(), 30)
  // 非法日期不发 at，由弹窗的提交门槛拦截。
  const bad = schedulePayload({
    ...base,
    schedule: "once",
    scheduleDate: "bogus",
  })
  assert.equal(bad.at, undefined)
})

test("schedulePayload keeps cron and manual untouched", () => {
  const base = {
    cron: "",
    scheduleSecond: "0",
    scheduleMinute: "0",
    scheduleHour: "0",
    scheduleWeekday: "0",
    scheduleMonthDay: "1",
    scheduleDate: "",
  }
  assert.deepEqual(
    schedulePayload({ ...base, schedule: "cron", cron: " 0 3 * * 1 " }),
    {
      // 与旧实现一致：scheduleFor("manual") 自带 preset: "daily"，cron 覆盖 mode。
      mode: "cron",
      preset: "daily",
      cron: "0 3 * * 1",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      enabled: true,
    } as never
  )
  assert.equal(
    schedulePayload({ ...base, schedule: "manual", cron: "" }).enabled,
    false
  )
})

test("schedulePayload falls back on malformed values instead of sending them", () => {
  const base = {
    cron: "",
    scheduleSecond: "0",
    scheduleMinute: "0",
    scheduleHour: "0",
    scheduleWeekday: "0",
    scheduleMonthDay: "1",
    scheduleDate: "",
  }
  const payload = schedulePayload({
    ...base,
    schedule: "monthly",
    scheduleHour: "bogus",
    scheduleMonthDay: "bogus",
  })
  assert.deepEqual(payload, {
    mode: "preset",
    preset: "monthly",
    second: 0,
    minute: 0,
    hour: 0,
    month_day: 1,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    enabled: true,
  } as never)
})

test("initialFormFor keeps a once schedule and its local time", () => {
  // Local constructor avoids depending on the CI timezone.
  const at = new Date(2026, 4, 6, 14, 30, 0)
  const task = {
    name: "once",
    operation: "copy",
    source: { kind: "local", path: "/a" },
    target: { kind: "local", path: "/b" },
    schedule: {
      mode: "once",
      at: at.toISOString(),
      timezone: "UTC",
      enabled: true,
    },
    enabled: true,
    destructive: false,
    impact: "",
  } as unknown as SyncTask
  const form = initialFormFor(task)
  assert.equal(form.schedule, "once")
  assert.equal(form.scheduleDate, "2026-05-06")
  assert.equal(form.scheduleHour, "14")
  assert.equal(form.scheduleMinute, "30")

  const payload = schedulePayload(form)
  assert.equal(payload.mode, "once")
  assert.equal(payload.at, at.toISOString())
})

test("initialFormFor prefills schedule time details from the task", () => {
  const task = {
    name: "timed",
    operation: "copy",
    source: { kind: "local", path: "/a" },
    target: { kind: "local", path: "/b" },
    schedule: {
      mode: "preset",
      preset: "monthly",
      second: 45,
      minute: 30,
      hour: 8,
      month_day: 15,
      timezone: "UTC",
      enabled: true,
    },
    enabled: true,
    destructive: false,
    impact: "",
  } as unknown as SyncTask
  const form = initialFormFor(task)
  assert.equal(form.schedule, "monthly")
  assert.equal(form.scheduleSecond, "45")
  assert.equal(form.scheduleMinute, "30")
  assert.equal(form.scheduleHour, "8")
  assert.equal(form.scheduleMonthDay, "15")
  // 缺失字段回退到与后端一致的历史默认值。
  const legacy = initialFormFor({
    ...task,
    schedule: {
      mode: "preset",
      preset: "weekly",
      timezone: "UTC",
      enabled: true,
    },
  } as unknown as SyncTask)
  assert.equal(legacy.scheduleMinute, "0")
  assert.equal(legacy.scheduleHour, "0")
  assert.equal(legacy.scheduleWeekday, "0")
  assert.equal(legacy.scheduleMonthDay, "1")
})
