import assert from "node:assert/strict"
import { test } from "node:test"

import { filterTasks, sortTasks } from "./task-list-filter.ts"
import type { SyncTask } from "@/lib/types"

function task(
  partial: Partial<SyncTask> & Pick<SyncTask, "id" | "name">
): SyncTask {
  return {
    id: partial.id,
    name: partial.name,
    operation: partial.operation ?? "copy",
    source: partial.source ?? { kind: "local", path: "/tmp/source" },
    target: partial.target ?? {
      kind: "remote",
      remote: "archive",
      path: "docs",
    },
    destructive: partial.destructive ?? false,
    impact: partial.impact ?? "",
    enabled: partial.enabled ?? true,
    next_run: partial.next_run,
  }
}

test("filterTasks matches name, endpoint paths and remote names", () => {
  const tasks = [
    task({ id: "a", name: "照片备份" }),
    task({
      id: "b",
      name: "Documents",
      source: { kind: "remote", remote: "drive", path: "Docs" },
    }),
    task({
      id: "c",
      name: "临时文件",
      target: { kind: "local", path: "/Volumes/NAS/tmp" },
    }),
  ]

  assert.deepEqual(
    filterTasks(tasks, "照片", "all").map((item) => item.id),
    ["a"]
  )
  assert.deepEqual(
    filterTasks(tasks, "drive", "all").map((item) => item.id),
    ["b"]
  )
  assert.deepEqual(
    filterTasks(tasks, "nas", "all").map((item) => item.id),
    ["c"]
  )
})

test("filterTasks applies the operation filter and trims the query", () => {
  const tasks = [
    task({ id: "sync", name: "镜像", operation: "sync" }),
    task({ id: "move", name: "移动", operation: "move" }),
  ]

  assert.deepEqual(
    filterTasks(tasks, "  ", "move").map((item) => item.id),
    ["move"]
  )
  assert.deepEqual(
    filterTasks(tasks, "镜像", "copy").map((item) => item.id),
    []
  )
})

test("sortTasks keeps the server order by default", () => {
  const tasks = [
    task({ id: "b", name: "Beta" }),
    task({ id: "a", name: "Alpha" }),
  ]
  assert.deepEqual(
    sortTasks(tasks, "default").map((item) => item.id),
    ["b", "a"]
  )
})

test("sortTasks orders by name and next run, with missing runs last", () => {
  const tasks = [
    task({ id: "c", name: "Charlie", next_run: "2026-12-10T10:00:00Z" }),
    task({ id: "a", name: "Alpha" }),
    task({ id: "b", name: "Beta", next_run: "2026-12-09T10:00:00Z" }),
  ]

  assert.deepEqual(
    sortTasks(tasks, "name").map((item) => item.id),
    ["a", "b", "c"]
  )
  assert.deepEqual(
    sortTasks(tasks, "next_run").map((item) => item.id),
    ["b", "c", "a"]
  )
})
