import assert from "node:assert/strict"
import { test } from "node:test"

import { directorySuggestions, pathSuggestionBase } from "./suggest.ts"
import type { ListItem } from "../types.ts"

function item(name: string, isDir = true): ListItem {
  return {
    name,
    path: null,
    size: null,
    mime_type: null,
    mod_time: null,
    is_dir: isDir,
  }
}

test("pathSuggestionBase splits the parent directory and typed prefix", () => {
  assert.deepEqual(pathSuggestionBase("/Users/gsx/Work"), {
    base: "/Users/gsx",
    prefix: "Work",
  })
  assert.deepEqual(pathSuggestionBase("/Users"), { base: "/", prefix: "Users" })
  assert.deepEqual(pathSuggestionBase("/Users/gsx/"), {
    base: "/Users/gsx",
    prefix: "",
  })
  assert.deepEqual(pathSuggestionBase("/"), { base: "/", prefix: "" })
})

test("pathSuggestionBase expands the home directory", () => {
  assert.deepEqual(pathSuggestionBase("~/Work", "/Users/gsx"), {
    base: "/Users/gsx",
    prefix: "Work",
  })
  assert.deepEqual(pathSuggestionBase("~", "/Users/gsx"), {
    base: "/Users/gsx",
    prefix: "",
  })
  assert.equal(pathSuggestionBase("~/Work"), null)
  assert.equal(pathSuggestionBase("user/Work"), null)
  assert.equal(pathSuggestionBase(""), null)
})

test("directorySuggestions keeps matching directories, sorted and capped", () => {
  const items = [
    item("WorkSpace"),
    item("workshop"),
    item("Downloads"),
    item("notes.txt", false),
    item("", false),
  ]
  const suggestions = directorySuggestions(items, "/Users/gsx", "work")
  assert.deepEqual(
    suggestions.map((suggestion) => suggestion.name),
    ["workshop", "WorkSpace"]
  )
  assert.equal(suggestions[0].path, "/Users/gsx/workshop")

  const all = directorySuggestions(items, "/Users/gsx", "", 2)
  assert.deepEqual(
    all.map((suggestion) => suggestion.name),
    ["Downloads", "workshop"]
  )
})
