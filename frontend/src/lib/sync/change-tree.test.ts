import assert from "node:assert/strict"
import { test } from "node:test"

import { buildChangeTree } from "./change-tree.ts"

test("buildChangeTree groups files under directories and counts leaves", () => {
  const tree = buildChangeTree([
    { name: "z.txt", what: "transferring", size: 10 },
    { name: "sub/c.txt", what: "transferring", size: 7 },
    { name: "sub/deep/e.txt", what: "deleting", size: 3 },
    { name: "sub/d.txt", what: "moving", size: 4 },
    { name: "a.txt", what: "deleting", size: 2 },
    { name: "sub/c.txt", what: "deleting", size: 7 },
  ])

  assert.deepEqual(
    tree.map((node) => node.name),
    ["sub", "a.txt", "z.txt"]
  )
  const sub = tree[0]
  assert.equal(sub?.kind, "dir")
  if (sub?.kind !== "dir") {
    return
  }
  assert.equal(sub.count, 3)
  assert.deepEqual(
    sub.children.map((node) => node.name),
    ["deep", "c.txt", "d.txt"]
  )
  const deep = sub.children[0]
  if (deep?.kind !== "dir" || sub.children[1]?.kind !== "file") {
    throw new Error("unexpected tree shape")
  }
  assert.equal(deep.count, 1)
  assert.equal(sub.children[1].path, "sub/c.txt")
  // 同名文件保留第一次出现的条目。
  assert.equal(sub.children[1].entry.what, "transferring")
})

test("buildChangeTree normalizes Windows separators and ignores empty names", () => {
  const tree = buildChangeTree([
    { name: "sub\\win.txt", what: "transferring" },
    { name: "", what: "transferring" },
  ])
  assert.equal(tree.length, 1)
  const sub = tree[0]
  if (sub?.kind !== "dir") {
    throw new Error("unexpected root node")
  }
  const file = sub.children[0]
  if (file?.kind !== "file") {
    throw new Error("unexpected child node")
  }
  assert.equal(file.path, "sub/win.txt")
})
