import assert from "node:assert/strict"
import { test } from "node:test"

import type { ListItem } from "../types.ts"
import { filterItems, orderItems, sortItems } from "./item-order.ts"

function item(partial: Partial<ListItem>): ListItem {
  return {
    name: null,
    path: null,
    size: null,
    mime_type: null,
    mod_time: null,
    is_dir: false,
    ...partial,
  }
}

const mixed: ListItem[] = [
  item({ name: "b.txt", size: 20, mod_time: "2024-01-02T00:00:00Z" }),
  item({ name: "docs", is_dir: true, mod_time: "2024-01-03T00:00:00Z" }),
  item({ name: "a.txt", size: 10, mod_time: "2024-01-01T00:00:00Z" }),
  item({ name: "assets", is_dir: true, mod_time: "2024-01-04T00:00:00Z" }),
]

test("sortItems keeps directories first", () => {
  const sorted = sortItems(mixed, "name", "asc")
  assert.deepEqual(
    sorted.map((entry) => entry.name),
    ["assets", "docs", "a.txt", "b.txt"]
  )
})

test("sortItems honors size and mod_time with direction", () => {
  // 目录（size 为空按 0 计）仍然排在文件前面，方向只作用于同类比较。
  assert.deepEqual(
    sortItems(mixed, "size", "desc").map((entry) => entry.name),
    ["docs", "assets", "b.txt", "a.txt"]
  )
  assert.deepEqual(
    sortItems(mixed, "mod_time", "asc").map((entry) => entry.name),
    ["docs", "assets", "a.txt", "b.txt"]
  )
})

test("filterItems matches names case-insensitively", () => {
  assert.deepEqual(
    filterItems(mixed, "A.TXT").map((entry) => entry.name),
    ["a.txt"]
  )
  assert.equal(filterItems(mixed, "   ").length, mixed.length)
})

test("orderItems filters before ordering", () => {
  assert.deepEqual(
    orderItems(mixed, "txt", "size", "asc").map((entry) => entry.name),
    ["a.txt", "b.txt"]
  )
})
