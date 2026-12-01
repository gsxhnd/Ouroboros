import assert from "node:assert/strict"
import { test } from "node:test"

import {
  acceleratorChips,
  acceleratorFromEvent,
  modifierTokens,
  type ShortcutKeyEvent,
} from "./accelerator.ts"

function keyEvent(overrides: Partial<ShortcutKeyEvent>): ShortcutKeyEvent {
  return {
    key: "o",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...overrides,
  }
}

test("acceleratorChips splits modifiers and key per platform", () => {
  assert.deepEqual(acceleratorChips("CmdOrCtrl+Shift+O", true), ["⌘", "⇧", "O"])
  assert.deepEqual(acceleratorChips("CmdOrCtrl+Shift+O", false), [
    "Ctrl",
    "Shift",
    "O",
  ])
  assert.deepEqual(acceleratorChips("CmdOrCtrl+Q", true), ["⌘", "Q"])
  assert.deepEqual(acceleratorChips("Ctrl+Alt+1", false), ["Ctrl", "Alt", "1"])
})

test("acceleratorChips keeps unknown modifiers and raw keys visible", () => {
  // 手改坏的配置不隐藏，方便发现。
  assert.deepEqual(acceleratorChips("Hyper+X", false), ["Hyper", "X"])
  assert.deepEqual(acceleratorChips("F5", true), ["F5"])
  assert.deepEqual(acceleratorChips("", true), [])
})

test("acceleratorChips displays named keys", () => {
  assert.deepEqual(acceleratorChips("CmdOrCtrl+Space", true), ["⌘", "Space"])
  assert.deepEqual(acceleratorChips("Ctrl+ArrowUp", false), ["Ctrl", "↑"])
})

test("acceleratorFromEvent folds platform modifiers into CmdOrCtrl", () => {
  assert.equal(
    acceleratorFromEvent(
      keyEvent({ key: "o", metaKey: true, shiftKey: true }),
      true
    ),
    "CmdOrCtrl+Shift+O"
  )
  assert.equal(
    acceleratorFromEvent(
      keyEvent({ key: "o", ctrlKey: true, shiftKey: true }),
      false
    ),
    "CmdOrCtrl+Shift+O"
  )
})

test("acceleratorFromEvent keeps secondary modifiers distinct", () => {
  // mac 上的实体 Ctrl 与其他平台的 Win 键是有意义的独立修饰键。
  assert.equal(
    acceleratorFromEvent(keyEvent({ key: "o", ctrlKey: true }), true),
    "Ctrl+O"
  )
  assert.equal(
    acceleratorFromEvent(keyEvent({ key: "o", metaKey: true }), false),
    "Super+O"
  )
  assert.equal(
    acceleratorFromEvent(
      keyEvent({ key: "1", ctrlKey: true, altKey: true }),
      false
    ),
    "CmdOrCtrl+Alt+1"
  )
})

test("acceleratorFromEvent maps named keys and uppercases letters", () => {
  assert.equal(
    acceleratorFromEvent(keyEvent({ key: " ", metaKey: true }), true),
    "CmdOrCtrl+Space"
  )
  assert.equal(
    acceleratorFromEvent(keyEvent({ key: "ArrowUp", metaKey: true }), true),
    "CmdOrCtrl+Up"
  )
  assert.equal(
    acceleratorFromEvent(
      keyEvent({ key: "O", metaKey: true, shiftKey: true }),
      true
    ),
    "CmdOrCtrl+Shift+O"
  )
  assert.equal(
    acceleratorFromEvent(keyEvent({ key: "+", ctrlKey: true }), false),
    "CmdOrCtrl+Plus"
  )
})

test("acceleratorFromEvent rejects modifier-only and bare key presses", () => {
  assert.equal(
    acceleratorFromEvent(keyEvent({ key: "Shift", shiftKey: true }), true),
    null
  )
  assert.equal(
    acceleratorFromEvent(keyEvent({ key: "Meta", metaKey: true }), true),
    null
  )
  // 没有修饰键的普通按键不收，避免全局裸键劫持。
  assert.equal(acceleratorFromEvent(keyEvent({ key: "o" }), true), null)
  // F 功能键例外。
  assert.equal(acceleratorFromEvent(keyEvent({ key: "F5" }), true), "F5")
  assert.equal(acceleratorFromEvent(keyEvent({ key: "Escape" }), true), null)
})

test("modifierTokens mirrors held modifiers live", () => {
  const mac = keyEvent({ key: "Shift", metaKey: true, shiftKey: true })
  assert.deepEqual(modifierTokens(mac, true), ["⌘", "⇧"])
  // keyup：Shift 已松开，标志位里只剩 ⌘。
  const released = keyEvent({ key: "Shift", metaKey: true })
  assert.deepEqual(modifierTokens(released, true), ["⌘"])
  const win = keyEvent({ key: "Shift", ctrlKey: true, altKey: true })
  assert.deepEqual(modifierTokens(win, false), ["Ctrl", "Alt"])
  assert.deepEqual(modifierTokens(keyEvent({ key: "o" }), false), [])
})
