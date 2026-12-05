import assert from "node:assert/strict"
import { test } from "node:test"

import {
  localStorageOptions,
  remoteOptions,
  validateMountForm,
  withCustomLocalOption,
  type MountFormValues,
} from "./mount-form-model.ts"
import type { StorageNode } from "@/lib/types"

const valid: MountFormValues = {
  name: "Photos",
  remote: "drive",
  remotePath: "photos/2024",
  localPath: "/mnt/photos",
}

test("validateMountForm accepts a complete mount", () => {
  assert.deepEqual(validateMountForm(valid), {})
})

test("validateMountForm reports each invalid field", () => {
  assert.deepEqual(
    validateMountForm({
      name: "  ",
      remote: "",
      remotePath: "/absolute/path",
      localPath: "gdrive:photos",
    }),
    {
      name: "nameRequired",
      remote: "remoteRequired",
      remotePath: "remotePathInvalid",
      localPath: "localPathInvalid",
    }
  )
})

test("validateMountForm allows an empty remote sub path", () => {
  assert.deepEqual(validateMountForm({ ...valid, remotePath: "  " }), {})
})

test("remoteOptions shows type and drops duplicates", () => {
  assert.deepEqual(
    remoteOptions([
      { name: "drive", type: "drive" },
      { name: " ", type: "s3" },
      { name: "drive", type: "other" },
      { name: "nas" },
    ]),
    [
      { value: "drive", label: "drive · drive" },
      { value: "nas", label: "nas" },
    ]
  )
})

test("localStorageOptions uses favorite nodes, adds home dir and dedupes", () => {
  const nodes: StorageNode[] = [
    {
      id: "1",
      kind: "local",
      label: "Photos",
      local_path: "/mnt/photos",
    },
    {
      id: "2",
      kind: "local",
      label: "Duplicate",
      local_path: "/mnt/photos",
    },
    { id: "3", kind: "remote", label: "drive", remote: { name: "drive" } },
    { id: "4", kind: "local", label: "Relative", local_path: "photos" },
  ]

  assert.deepEqual(localStorageOptions(nodes, "/home/user"), [
    {
      value: "/home/user",
      name: "/home/user",
      path: "/home/user",
      source: "home",
    },
    {
      value: "/mnt/photos",
      name: "Photos",
      path: "/mnt/photos",
      source: "favorite",
    },
  ])
})

test("withCustomLocalOption only adds a valid missing path", () => {
  const options = [
    {
      value: "/mnt/photos",
      name: "Photos",
      path: "/mnt/photos",
      source: "favorite" as const,
    },
  ]
  assert.deepEqual(withCustomLocalOption(options, "  /tmp/other  "), [
    {
      value: "/tmp/other",
      name: "/tmp/other",
      path: "/tmp/other",
      source: "custom",
    },
    options[0],
  ])
  assert.deepEqual(withCustomLocalOption(options, "/mnt/photos"), options)
  assert.deepEqual(withCustomLocalOption(options, "relative/path"), options)
})
