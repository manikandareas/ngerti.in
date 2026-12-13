import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceDesktopShortcuts, workspaceShortcutAction } from './workspace-shortcuts.ts'

import type { ShortcutInput } from './lib/sessionShortcuts.ts'

const input = (key: string, code: string, patch: Partial<ShortcutInput> = {}): ShortcutInput => ({
  key, code, meta: true, control: false, alt: false, shift: false, isComposing: false, ...patch,
})

test('Tauri uses the original workspace navigation and focus shortcut mapping', () => {
  const cases = [
    [input('k', 'KeyK'), 'search-sessions'],
    [input('n', 'KeyN'), 'new-chat'],
    [input('t', 'KeyT'), 'new-tab'],
    [input('w', 'KeyW'), 'close-tab'],
    [input('{', 'BracketLeft', { shift: true }), 'previous-tab'],
    [input('}', 'BracketRight', { shift: true }), 'next-tab'],
    [input('<', 'Comma', { shift: true }), 'open-team-settings'],
    [input(',', 'Comma'), 'open-settings'],
    [input('b', 'KeyB'), 'toggle-sidebar'],
    [input('Enter', 'Enter', { shift: true }), 'toggle-dock-expanded'],
    [input('j', 'KeyJ'), 'toggle-dock'],
    [input('/', 'Slash'), 'shortcuts-help'],
    [input('T', 'KeyT', { shift: true }), 'reopen-closed-tab'],
    [input('9', 'Digit9'), 'select-tab-9'],
    [input('2', 'Digit2', { meta: false, control: true }), 'select-sidebar-tab-2'],
    [input('F6', 'F6', { meta: false, shift: true }), 'focus-previous-region'],
    [input('E', 'KeyE', { shift: true }), 'open-computers'],
  ] as const

  for (const [event, action] of cases) assert.equal(workspaceShortcutAction(event, true, true), action)
  assert.equal(workspaceShortcutAction(input('©', 'KeyC', { alt: true }), true, true), null)
  assert.equal(workspaceShortcutAction(input('k', 'KeyK', { isComposing: true }), true, true), null)
  assert.equal(workspaceShortcutAction(input('®', 'KeyR', { alt: true }), true, false), null)
  assert.equal(workspaceShortcutAction(input('®', 'KeyR', { alt: true }), true, true), 'rename-chat')
})

function keyEvent(fields: ShortcutInput, repeat = false) {
  return Object.assign(new Event('keydown', { cancelable: true }), {
    key: fields.key, code: fields.code, metaKey: fields.meta, ctrlKey: fields.control,
    altKey: fields.alt, shiftKey: fields.shift, isComposing: fields.isComposing, repeat,
  })
}

test('desktop dispatch is single-delivery, suspended during account screens and removable', () => {
  const target = new EventTarget()
  const shortcuts = workspaceDesktopShortcuts(target, true)
  const actions: string[] = []
  const offA = shortcuts.onAppShortcut((action) => actions.push(`a:${action}`))
  const offB = shortcuts.onAppShortcut((action) => actions.push(`b:${action}`))

  const newTab = keyEvent(input('t', 'KeyT'))

  target.dispatchEvent(newTab)
  assert.equal(newTab.defaultPrevented, true)
  assert.deepEqual(actions.splice(0), ['a:new-tab', 'b:new-tab'])

  const repeated = keyEvent(input('t', 'KeyT'), true)

  target.dispatchEvent(repeated)
  assert.equal(repeated.defaultPrevented, false)
  shortcuts.suspendAppShortcuts(true)
  const suspended = keyEvent(input('k', 'KeyK'))

  target.dispatchEvent(suspended)
  assert.equal(suspended.defaultPrevented, false)
  assert.deepEqual(actions, [])
  shortcuts.suspendAppShortcuts(false)

  offB()
  shortcuts.setSessionShortcutsActive(true)
  target.dispatchEvent(keyEvent(input('®', 'KeyR', { alt: true })))
  assert.deepEqual(actions.splice(0), ['a:rename-chat'])
  shortcuts.setSessionShortcutsActive(false)
  target.dispatchEvent(keyEvent(input('®', 'KeyR', { alt: true })))
  assert.deepEqual(actions, [])
  offA()
  const removed = keyEvent(input('t', 'KeyT'))

  target.dispatchEvent(removed)
  assert.equal(removed.defaultPrevented, false)
  assert.deepEqual(actions, [])
})
