import assert from "node:assert/strict"
import { test } from "node:test"

import {
  groupNavItems,
  moveNavPath,
  moveNavPathTo,
  normalizeNavOrder,
  orderedNavItems,
  type NavOrderItem,
} from "./nav-order.ts"

const items: NavOrderItem[] = [
  {
    path: "/a",
    labelKey: "nav.a",
    groupId: "workspace",
    groupLabelKey: "nav.workspace",
  },
  {
    path: "/b",
    labelKey: "nav.b",
    groupId: "workspace",
    groupLabelKey: "nav.workspace",
  },
  {
    path: "/api",
    labelKey: "nav.api",
    groupId: "system",
    groupLabelKey: "nav.system",
  },
  {
    path: "/settings",
    labelKey: "nav.settings",
    groupId: "system",
    groupLabelKey: "nav.system",
    pinned: true,
  },
]

test("normalizeNavOrder drops invalid and duplicate paths, appends missing defaults", () => {
  assert.deepEqual(
    normalizeNavOrder(["/b", "/b", "/unknown", 42, "/a"], items),
    ["/b", "/a", "/api"]
  )
  assert.deepEqual(normalizeNavOrder(null, items), ["/a", "/b", "/api"])
  assert.deepEqual(normalizeNavOrder("not-an-array", items), [
    "/a",
    "/b",
    "/api",
  ])
})

test("orderedNavItems keeps items in stored order and excludes pinned ones", () => {
  const result = orderedNavItems(["/api", "/b"], items)
  assert.deepEqual(
    result.map((item) => item.path),
    ["/api", "/b", "/a"]
  )
  assert.ok(result.every((item) => !item.pinned))
})

test("moveNavPath clamps at both ends", () => {
  const order = ["/a", "/b", "/api"]
  assert.deepEqual(moveNavPath(order, "/b", -1, items), ["/b", "/a", "/api"])
  assert.deepEqual(moveNavPath(order, "/b", 1, items), ["/a", "/api", "/b"])
  assert.deepEqual(moveNavPath(order, "/a", -1, items), order)
  assert.deepEqual(moveNavPath(order, "/api", 1, items), order)
  assert.deepEqual(order, ["/a", "/b", "/api"])
})

test("moveNavPathTo moves an item to the target position", () => {
  const order = ["/a", "/b", "/api"]
  assert.deepEqual(moveNavPathTo(order, "/api", "/a", items), [
    "/api",
    "/a",
    "/b",
  ])
  assert.deepEqual(moveNavPathTo(order, "/a", "/api", items), [
    "/b",
    "/api",
    "/a",
  ])
  assert.deepEqual(moveNavPathTo(order, "/a", "/a", items), order)
})

test("groupNavItems orders groups by first appearance and skips pinned items", () => {
  const ordered = orderedNavItems(["/api", "/b", "/a"], items)
  const groups = groupNavItems(ordered)
  assert.deepEqual(
    groups.map((group) => group.id),
    ["system", "workspace"]
  )
  assert.deepEqual(
    groups.map((group) => group.labelKey),
    ["nav.system", "nav.workspace"]
  )
  assert.deepEqual(
    groups[1].items.map((item) => item.path),
    ["/b", "/a"]
  )
})
