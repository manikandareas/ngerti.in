import { useSyncExternalStore } from 'react'
import { t } from '../../../i18n'
import { comboText, isMac } from '../../../lib/platform'
import { SESSION_SHORTCUTS } from '../../../lib/sessionShortcuts'
import { SHORTCUT_GROUPS } from '../../../lib/shortcutsCatalog'
import { accountScoped, readAccountStorage, writeAccountStorage } from '../../accountStorage'
import type { PaletteCommand } from '../../../components/session-search/paletteCommands'

export const codeCommands = [
  ['launcher', t('Open workspace launcher'), 'mod+shift+k'],
  ['files', t('Find file in project'), 'mod+p'],
  ['search', t('Search project contents'), 'mod+shift+f'],
  ['terminal', t('Toggle terminal'), isMac ? 'ctrl+`' : 'mod+`'],
  ['details', t('Toggle task details'), ''],
  ['diff', t('Review changes'), ''],
  ['git', t('Git'), ''],
  ['actions', t('Project actions'), ''],
  ['history', t('History'), ''],
  ['links', t('Linked PRs and issues'), ''],
  ['pulls', t('Pull requests'), ''],
  ['browser', t('Browser'), ''],
  ['device', t('Device'), ''],
  ['subagents', t('Subagents'), ''],
  ['chats', t('Side chats'), ''],
  ['attempts', t('Compare attempts'), ''],
  ['jobs', t('Jobs'), ''],
  ['usage', t('Usage and health'), ''],
] as const
export type CodeCommand = (typeof codeCommands)[number][0]
export type CodeBindings = Record<CodeCommand, string>
export const defaultBindings = Object.fromEntries(
  codeCommands.map(([id, , key]) => [id, key]),
) as CodeBindings

const key = 'ngertiin.code.keys.v1'
const notify = 'ngertiin:code-keys'
const canonical = (combo: string) =>
  combo
    .split('+')
    .map((value) => (!isMac && value === 'ctrl' ? 'mod' : value.toLowerCase()))
    .sort((a, b) => a.localeCompare(b))
    .join('+')
const reserved = new Map<string, string>()

for (const { entries } of SHORTCUT_GROUPS)
  for (const entry of entries)
    for (const combo of entry.combos) reserved.set(canonical(combo), entry.label)
for (const item of SESSION_SHORTCUTS)
  if (!item.macOnly || isMac) reserved.set(canonical(item.combo), item.action)
for (const combo of [
  'mod+q',
  'mod+h',
  'mod+m',
  'mod+r',
  'mod+z',
  'mod+shift+z',
  'mod+y',
  'mod+v',
  'mod+shift+v',
  'mod+x',
  'mod+a',
  'mod+c',
  'mod+s',
  'mod+shift+s',
  'mod+l',
  'mod+o',
  'mod+tab',
  'mod+shift+up',
  'mod+shift+down',
  ...Array.from({ length: 10 }, (_, i) => 'mod+' + String(i)),
])
  reserved.set(canonical(combo), t('System or editing shortcut'))

export function bindingConflict(id: CodeCommand, combo: string, bindings: CodeBindings) {
  if (!combo) return
  const normalized = canonical(combo)
  const other = codeCommands.find(
    ([candidate]) => candidate !== id && canonical(bindings[candidate]) === normalized,
  )

  return other?.[1] ?? reserved.get(normalized)
}

export function codeCombo(event: KeyboardEvent) {
  if (
    event.isComposing ||
    event.keyCode === 229 ||
    event.repeat ||
    (!event.ctrlKey && !event.metaKey) ||
    (!isMac && event.metaKey)
  )
    return ''
  const key =
    event.code === 'Backquote'
      ? '`'
      : /^Key[A-Z]$/.test(event.code)
        ? event.code.slice(-1).toLowerCase()
        : ''

  if (!key) return ''

  return [
    isMac && event.ctrlKey ? 'ctrl' : '',
    (isMac ? event.metaKey : event.ctrlKey) ? 'mod' : '',
    event.altKey ? 'alt' : '',
    event.shiftKey ? 'shift' : '',
    key,
  ]
    .filter(Boolean)
    .join('+')
}

let previous: string | undefined
let current = defaultBindings

function read() {
  const raw = readAccountStorage(key) ?? ''

  if (raw === previous) return current
  previous = raw
  current = { ...defaultBindings }
  try {
    const value = JSON.parse(raw || '{}')

    for (const [id] of codeCommands) {
      const combo: unknown = value?.[id]

      if (
        typeof combo !== 'string' ||
        (combo && !/^(?:ctrl\+)?(?:mod\+)?(?:alt\+)?(?:shift\+)?[a-z`]$/.test(combo))
      )
        continue
      if (combo && !/^(?:ctrl|mod)\+/.test(combo)) continue
      current[id] = combo
    }
    if (codeCommands.some(([id]) => bindingConflict(id, current[id], current)))
      current = { ...defaultBindings }
  } catch {
    /* Keep the defaults when a previous settings record cannot be read. */
  }

  return current
}
function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === accountScoped(key)) listener()
  }

  window.addEventListener('storage', onStorage)
  window.addEventListener(notify, listener)

  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(notify, listener)
  }
}
export function useCodeBindings() {
  return useSyncExternalStore(subscribe, read, () => defaultBindings)
}
export function saveCodeBindings(next: CodeBindings) {
  writeAccountStorage(key, JSON.stringify(next))
  window.dispatchEvent(new Event(notify))
}
export function bindingHint(combo: string) {
  return combo ? comboText(combo) : t('Unassigned')
}

// Only a mounted, focused checkout publishes capabilities to the shared palette.
const empty: PaletteCommand[] = []
let commands = empty
const subscribers = new Set<() => void>()
const listen = (listener: () => void) => {
  subscribers.add(listener)

  return () => {
    subscribers.delete(listener)
  }
}

export function publishCodeCommands(next: PaletteCommand[]) {
  commands = next
  for (const subscriber of subscribers) subscriber()

  return () => {
    if (commands !== next) return
    commands = empty
    for (const subscriber of subscribers) subscriber()
  }
}
export function useCodeCommands() {
  return useSyncExternalStore(
    listen,
    () => commands,
    () => empty,
  )
}
