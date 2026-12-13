import { sidebarShortcutAction } from '../host/main/sidebar-shortcuts.ts'
import { computersShortcut } from './lib/computersShortcut.ts'
import { regionShortcut } from './lib/regionShortcut.ts'
import { matchSessionShortcut } from './lib/sessionShortcuts.ts'

import type { AppShortcutAction } from './api/window-shell'
import type { ShortcutInput } from './lib/sessionShortcuts'

// Adapted from electron/main/windows.ts and window-shortcuts.ts (5f19c1db).
export function workspaceShortcutAction(
  input: ShortcutInput,
  mac: boolean,
  sessionActive: boolean,
): AppShortcutAction | null {
  if (input.isComposing) return null
  const sessionAction =
    sidebarShortcutAction(input, mac) ??
    (sessionActive ? matchSessionShortcut(input, mac) : null) ??
    regionShortcut(input) ??
    computersShortcut(input, mac)

  if (sessionAction) return sessionAction

  const key = input.key.toLowerCase()
  const code = input.code
  const { shift } = input
  const modOnly = mac ? input.meta && !input.control : input.control && !input.meta

  if (!modOnly || input.alt) return null

  if (!shift && key === 'k') return 'search-sessions'
  if (!shift && key === 'n') return 'new-chat'
  if (!shift && key === 't') return 'new-tab'
  if (!shift && key === 'w') return 'close-tab'
  if (shift && (key === '[' || key === '{' || code === 'BracketLeft')) return 'previous-tab'
  if (shift && (key === ']' || key === '}' || code === 'BracketRight')) return 'next-tab'
  if (shift && (key === ',' || key === '<' || code === 'Comma')) return 'open-team-settings'
  if (!shift && key === ',') return 'open-settings'
  if (!shift && key === 'b') return 'toggle-sidebar'
  if (shift && key === 'enter') return 'toggle-dock-expanded'
  if (!shift && key === 'j') return 'toggle-dock'
  if (!shift && (key === '/' || code === 'Slash')) return 'shortcuts-help'
  if (shift && key === 't') return 'reopen-closed-tab'
  if (!shift && /^[1-9]$/.test(key)) return `select-tab-${key}` as AppShortcutAction

  return null
}

/** Relay WebKit keyboard events to the unchanged upstream shortcut consumers. */
export function workspaceDesktopShortcuts(target: EventTarget, mac: boolean) {
  const subscribers = new Set<(action: AppShortcutAction) => void>()
  let sessionActive = false
  let suspended = false

  const keydown = (raw: Event) => {
    const event = raw as KeyboardEvent

    if (!subscribers.size || suspended || event.defaultPrevented || event.repeat) return
    const element =
      typeof Element !== 'undefined' && event.target instanceof Element ? event.target : null

    if (
      element?.closest('[data-binding-editor],[data-code-device],[data-code-browser]') ||
      (element?.closest('[data-code-terminal],.xterm') && event.key !== 'F6') ||
      (element?.closest('[data-code-chat] [contenteditable="true"]') &&
        event.altKey &&
        event.key === 'ArrowUp' &&
        !event.shiftKey)
    )
      return
    const action = workspaceShortcutAction(
      {
        key: event.key,
        code: event.code,
        meta: event.metaKey,
        control: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        isComposing: event.isComposing,
      },
      mac,
      sessionActive,
    )

    if (!action) return
    if (
      (action === 'focus-next-region' || action === 'focus-previous-region') &&
      !target.dispatchEvent(
        new CustomEvent('ngertiin:code-shortcut', { detail: action, cancelable: true }),
      )
    ) {
      event.preventDefault()
      event.stopImmediatePropagation()

      return
    }
    // The upstream native shortcut consumes the key before it reaches the page.
    // In particular do not also fire the sidebar's DOM fallback.
    event.preventDefault()
    event.stopImmediatePropagation()
    for (const subscriber of [...subscribers]) subscriber(action)
  }

  return {
    onAppShortcut: (subscriber: (action: AppShortcutAction) => void) => {
      if (!subscribers.size) target.addEventListener('keydown', keydown, true)
      subscribers.add(subscriber)

      return () => {
        subscribers.delete(subscriber)
        if (!subscribers.size) target.removeEventListener('keydown', keydown, true)
      }
    },
    suspendAppShortcuts: (next: boolean) => {
      suspended = next
    },
    setSessionShortcutsActive: (next: boolean) => {
      sessionActive = next
    },
  }
}
