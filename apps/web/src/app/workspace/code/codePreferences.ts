import { useSyncExternalStore } from 'react'
import { accountScoped, readAccountStorage, writeAccountStorage } from '../../accountStorage'

const key = 'ngertiin.code.preferences.v1'
const notify = 'ngertiin:code-preferences'

export const codeOptions = {
  send: ['enter', 'mod-enter'],
  followUp: ['steer', 'queue'],
  editQueue: ['alt-up', 'mod-shift-up', 'disabled'],
  working: ['separate', 'active'],
  reading: ['off', 'slow', 'normal', 'fast'],
  suggestions: ['on', 'off'],
  links: ['chips', 'plain'],
  voice: ['on', 'off'],
  notifications: ['private', 'preview', 'off'],
  confirmDiscard: ['on', 'off'],
  autoDiff: ['off', 'on'],
  autoPull: ['off', 'on'],
  autoChild: ['off', 'on'],
  activity: ['normal', 'compact', 'hide-success', 'zen'],
} as const
export type CodePreferences = { favoriteModels: string[] } & {
  [K in keyof typeof codeOptions]: (typeof codeOptions)[K][number]
}
export const defaultCodePreferences: CodePreferences = {
  favoriteModels: [],
  reading: 'off',
  send: 'enter',
  followUp: 'steer',
  editQueue: 'alt-up',
  working: 'separate',
  suggestions: 'on',
  links: 'chips',
  voice: 'on',
  notifications: 'private',
  confirmDiscard: 'on',
  autoDiff: 'off',
  autoPull: 'off',
  autoChild: 'off',
  activity: 'normal',
}
let previous: string | undefined
let settings = defaultCodePreferences

export function loadSettings() {
  const value = readAccountStorage(key) ?? ''

  if (previous === value) return settings
  previous = value
  settings = { ...defaultCodePreferences }
  try {
    const raw = JSON.parse(value || '{}')

    if (Array.isArray(raw?.favoriteModels))
      settings.favoriteModels = raw.favoriteModels
        .filter((id: unknown) => typeof id === 'string' && id.length > 0 && id.length <= 500)
        .slice(0, 32)
    for (const name of Object.keys(codeOptions) as (keyof typeof codeOptions)[]) {
      if ((codeOptions[name] as readonly unknown[]).includes(raw?.[name]))
        Object.assign(settings, { [name]: raw[name] })
    }
  } catch {
    /* Older choices safely fall back to the current defaults. */
  }

  return settings
}
export function setCodePreferences(changes: Partial<CodePreferences>) {
  writeAccountStorage(key, JSON.stringify({ ...loadSettings(), ...changes }))
  window.dispatchEvent(new Event(notify))
}
function subscribe(listener: () => void) {
  const update = (e: StorageEvent) => {
    if (e.key === accountScoped(key)) listener()
  }

  window.addEventListener(notify, listener)
  window.addEventListener('storage', update)

  return () => {
    window.removeEventListener(notify, listener)
    window.removeEventListener('storage', update)
  }
}
export function useCodePreferences() {
  return useSyncExternalStore(subscribe, loadSettings, () => defaultCodePreferences)
}
