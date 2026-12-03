import assert from "node:assert/strict"
import { test } from "node:test"

import type { SyncTask } from "@/lib/types"

import {
  filtersPayload,
  initialFormFor,
  linesToPatterns,
  patternsToLines,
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
