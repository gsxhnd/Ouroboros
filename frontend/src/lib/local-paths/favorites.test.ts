import assert from "node:assert/strict"
import { test } from "node:test"

import { favoritePathLabel, localNodeFavoritePaths } from "./favorites.ts"

test("localNodeFavoritePaths keeps local node paths in order", () => {
  const nodes = [
    { kind: "local", local_path: "/tmp/a" },
    { kind: "remote", local_path: undefined },
    { kind: "local", local_path: " /tmp/b " },
    { kind: "local", local_path: "/tmp/a" },
    { kind: "local", local_path: "   " },
    { kind: "local" },
  ]
  assert.deepEqual(localNodeFavoritePaths(nodes), ["/tmp/a", "/tmp/b"])
})

test("localNodeFavoritePaths handles empty input", () => {
  assert.deepEqual(localNodeFavoritePaths([]), [])
})

test("favoritePathLabel takes the last path segment", () => {
  assert.equal(favoritePathLabel("/Users/me/WorkSpace"), "WorkSpace")
  assert.equal(favoritePathLabel("C:\\data\\photos\\"), "photos")
  assert.equal(favoritePathLabel("/"), "/")
  assert.equal(favoritePathLabel(" ~/docs "), "docs")
})
