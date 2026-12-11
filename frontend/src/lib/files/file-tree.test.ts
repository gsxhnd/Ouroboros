import assert from "node:assert/strict"
import { test } from "node:test"

import type { ListItem } from "../types.ts"
import { buildFileTreeRows, type TreeNodeData } from "./file-tree.ts"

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

const rootItems: ListItem[] = [
  item({ name: "docs", is_dir: true }),
  item({ name: "a.txt" }),
]

const cache: Record<string, TreeNodeData> = {
  docs: {
    status: "ready",
    items: [item({ name: "readme.md" }), item({ name: "sub", is_dir: true })],
  },
  "docs/sub": { status: "ready", items: [item({ name: "deep.txt" })] },
}

function rows(
  expanded: string[],
  overrides: Partial<Record<string, TreeNodeData>> = {}
) {
  const data = { ...cache, ...overrides }
  return buildFileTreeRows({
    rootItems,
    filter: "",
    sortKey: "name",
    sortDir: "asc",
    isExpanded: (relPath) => expanded.includes(relPath),
    nodeData: (relPath) => data[relPath],
  })
}

test("collapsed directories render as single rows", () => {
  const flat = rows([])
  assert.deepEqual(
    flat.map((row) => (row.kind === "item" ? row.relPath : row.status)),
    ["docs", "a.txt"]
  )
})

test("expanded directories walk nested items with depth and path rewrite", () => {
  const flat = rows(["docs", "docs/sub"])
  assert.deepEqual(
    flat.map((row) =>
      row.kind === "item"
        ? `${row.depth}:${row.relPath}`
        : `${row.depth}:${row.status}`
    ),
    [
      "0:docs",
      "1:docs/sub",
      "2:docs/sub/deep.txt",
      "1:docs/readme.md",
      "0:a.txt",
    ]
  )
  const deep = flat.find(
    (row) => row.kind === "item" && row.relPath === "docs/sub/deep.txt"
  )
  assert.ok(deep && deep.kind === "item")
  assert.equal(deep.item.path, "docs/sub/deep.txt")
})

test("expanded but unloaded directories render loading placeholders", () => {
  const flat = buildFileTreeRows({
    rootItems,
    filter: "",
    sortKey: "name",
    sortDir: "asc",
    isExpanded: (relPath) => relPath === "docs",
    nodeData: () => undefined,
  })
  assert.deepEqual(
    flat.map((row) => (row.kind === "item" ? row.relPath : row.status)),
    ["docs", "loading", "a.txt"]
  )
})

test("failed directories render an error placeholder", () => {
  const flat = rows(["docs"], { docs: { status: "error" } })
  assert.deepEqual(
    flat.map((row) => (row.kind === "item" ? row.relPath : row.status)),
    ["docs", "error", "a.txt"]
  )
})

test("filter keeps ancestors of loaded matches", () => {
  const flat = buildFileTreeRows({
    rootItems,
    filter: "deep",
    sortKey: "name",
    sortDir: "asc",
    isExpanded: (relPath) => relPath === "docs" || relPath === "docs/sub",
    nodeData: (relPath) => cache[relPath],
  })
  // docs 与 docs/sub 作为命中分支的祖先保留，未命中的兄弟行被隐藏。
  assert.deepEqual(
    flat.map((row) =>
      row.kind === "item"
        ? `${row.depth}:${row.relPath}`
        : `${row.depth}:${row.status}`
    ),
    ["0:docs", "1:docs/sub", "2:docs/sub/deep.txt"]
  )
})

test("filter and sort apply at every loaded level", () => {
  const flat = buildFileTreeRows({
    rootItems,
    filter: "readme",
    sortKey: "name",
    sortDir: "asc",
    isExpanded: (relPath) => relPath === "docs",
    nodeData: (relPath) => cache[relPath],
  })
  assert.deepEqual(
    flat.map((row) => (row.kind === "item" ? row.relPath : row.status)),
    ["docs", "docs/readme.md"]
  )
})
