import { readAccountStorage, writeAccountStorage } from '../../accountStorage.ts'

import { resourceId, repositoryPath, validTab } from './codeResources.ts'

import type { CodeResource, CodeTab } from './codeResources'

export type { SideTarget, CodeResource, CodeTab } from './codeResources'
export { resourceId, validReference, checkoutPath } from './codeResources.ts'

export const MIN_TOOL_WIDTH = 320

// Leave room for the window controls, Task title and actions in the chat header.
export function panelSpace(paneWidth: number) {
  const available = paneWidth - 480

  return { narrow: available < MIN_TOOL_WIDTH, maxWidth: Math.max(MIN_TOOL_WIDTH, available) }
}

export type PanelState = {
  tabs: CodeTab[]
  active?: string
  preview?: string
  visible: boolean
  maximized: boolean
  details: boolean
  width: number
  height: number
  repository?: string
}
const empty = (): PanelState => ({
  tabs: [],
  visible: false,
  maximized: false,
  details: true,
  width: 480,
  height: 255,
})

export function restorePanel(key: string): PanelState {
  const init = empty()

  try {
    const saved = JSON.parse(readAccountStorage(key) ?? 'null') as
      | (Omit<PanelState, 'details' | 'visible' | 'maximized'> & {
          details?: unknown
          visible?: unknown
          maximized?: unknown
        })
      | null

    if (!saved || !Array.isArray(saved.tabs)) return init
    const seen = new Set<string>()
    const tabs = saved.tabs.filter((tab) => {
      if (!validTab(tab) || seen.has(tab.id)) return false
      seen.add(tab.id)

      return true
    })
    const active = tabs.find((tab) => tab.id === saved.active) ?? tabs.at(-1)

    return {
      ...init,
      tabs,
      active: active?.id,
      preview: tabs.find((tab) => tab.id === saved.preview && tab.resource.kind === 'file')?.id,
      details: saved.details !== false,
      visible: saved.visible === true && Boolean(active),
      maximized: saved.maximized === true && Boolean(active),
      width: Number.isFinite(saved.width)
        ? Math.min(1800, Math.max(MIN_TOOL_WIDTH, saved.width))
        : init.width,
      height: Number.isFinite(saved.height)
        ? Math.min(1200, Math.max(120, saved.height))
        : init.height,
      repository: repositoryPath(saved.repository) ? saved.repository : undefined,
    }
  } catch {
    return init
  }
}
export function savePanel(key: string, layout: PanelState) {
  const tabs = layout.tabs
    .filter((t) => t.resource.kind !== 'terminal')
    .map(({ id, resource, opener, scroll, line, column, diff, runAt, hunk, folder }) => ({
      id,
      resource,
      opener,
      scroll,
      line,
      column,
      diff,
      runAt,
      hunk,
      folder,
    }))

  const stored = new Set(tabs.map((tab) => tab.id))
  const active = layout.active && stored.has(layout.active) ? layout.active : undefined

  for (const tab of tabs) if (tab.opener && !stored.has(tab.opener)) tab.opener = undefined
  writeAccountStorage(
    key,
    JSON.stringify({ ...layout, tabs, active, visible: Boolean(active) && layout.visible }),
  )
}
export function openResource(
  state: PanelState,
  resource: CodeResource,
  preview = false,
  location?: { line?: number; column?: number; searchText?: string },
): PanelState {
  const id = resourceId(resource)
  const existing = state.tabs.find((t) => t.id === id)
  // A single click turns the full-width explorer into a preview with its own tree.
  const explorer =
    resource.kind === 'file' && !resource.target && !state.preview
      ? state.tabs.find((row) => row.id === state.active && row.resource.kind === 'files')
      : undefined
  const replace = state.preview ?? explorer?.id
  const index = preview && !existing ? state.tabs.findIndex((t) => t.id === replace) : -1
  const opener = index >= 0 ? state.tabs[index].opener : state.active
  const tab: CodeTab = {
    ...(existing ?? { id, resource, opener }),
    ...(location?.line
      ? {
          line: location.line,
          column: location.column,
          scroll: undefined,
          reveal: (existing?.reveal ?? 0) + 1,
        }
      : {}),
    ...(resource.kind === 'search' && location?.searchText
      ? { searchText: location.searchText, reveal: (existing?.reveal ?? 0) + 1 }
      : {}),
  }

  // An explicit link should reveal its own revision even after the run picker
  // inside the same tab has been used to inspect a different change.
  if (resource.kind === 'diff' && existing?.resource.kind === 'diff') {
    const requested = resource.selection
    const current = existing.diff ?? existing.resource.selection

    if (
      (requested.runId && requested.runId !== current.runId) ||
      (requested.commit && requested.commit !== current.commit) ||
      (requested.baseRef && requested.baseRef !== current.baseRef) ||
      (requested.path && requested.path !== current.path)
    ) {
      tab.resource = resource
      tab.diff = undefined
      tab.hunk = undefined
      tab.runAt = undefined
      tab.reveal = (existing.reveal ?? 0) + 1
    }
  }
  const tabs = existing
    ? state.tabs.map((t) => (t.id === id ? tab : t))
    : index < 0
      ? [...state.tabs, tab]
      : state.tabs.map((t, i) => (i === index ? tab : t))

  return {
    ...state,
    tabs,
    visible: true,
    active: id,
    preview:
      preview && !existing ? id : !preview && state.preview === id ? undefined : state.preview,
  }
}
export function closeResources(state: PanelState, ids: Set<string>): PanelState {
  const index = state.tabs.findIndex((t) => t.id === state.active)
  const active = state.tabs[index]
  const tabs = state.tabs.filter((t) => !ids.has(t.id))
  const next =
    tabs.find((t) => t.id === state.active) ??
    tabs.find((t) => t.id === active?.opener) ??
    tabs[Math.min(index, tabs.length - 1)]

  return {
    ...state,
    tabs,
    active: next?.id,
    visible: Boolean(next) && state.visible,
    maximized: Boolean(next) && state.maximized,
    preview: state.preview && ids.has(state.preview) ? undefined : state.preview,
  }
}

/** Restore the last view, without treating its original link as a new reveal request. */
export function reopenResource(state: PanelState, tab: CodeTab): PanelState {
  if (tab.resource.kind === 'terminal' || tab.resource.kind === 'browser') return state
  const existing = state.tabs.some((row) => row.id === tab.id)
  const opener = state.tabs.some((row) => row.id === tab.opener) ? tab.opener : state.active

  return {
    ...state,
    tabs: existing ? state.tabs : [...state.tabs, { ...tab, opener }],
    active: tab.id,
    preview: state.preview === tab.id ? undefined : state.preview,
    visible: true,
  }
}
