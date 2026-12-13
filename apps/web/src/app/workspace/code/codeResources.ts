import type { DiffSelection } from '../../../lib/projectWorkspace'

export type SideTarget = { sessionId: string; binding: string }
export type CodeResource =
  | {
      kind:
        | 'files'
        | 'search'
        | 'git'
        | 'pulls'
        | 'actions'
        | 'history'
        | 'links'
        | 'subagents'
        | 'chats'
        | 'attempts'
        | 'jobs'
        | 'usage'
      repository?: string
    }
  | { kind: 'diff'; selection: DiffSelection; target?: SideTarget }
  | { kind: 'file'; path: string; target?: SideTarget }
  | { kind: 'browser'; tab: string; profile: 'private' | 'task' }
  | { kind: 'device' }
  | { kind: 'terminal'; terminalId: string }
  | { kind: 'pull'; repository?: string; number: number; resourceId: string; issue?: boolean }
  | { kind: 'side'; sessionId: string }

export type CodeTab = {
  id: string
  resource: CodeResource
  browserAddress?: string
  opener?: string
  diff?: DiffSelection
  runAt?: number
  hunk?: number
  folder?: string
  scroll?: number
  line?: number
  column?: number
  searchText?: string
  reveal?: number
}
export const resourceId = (r: CodeResource) => {
  switch (r.kind) {
    case 'file':
      return JSON.stringify([
        r.kind,
        r.path,
        ...(r.target ? [r.target.sessionId, r.target.binding] : []),
      ])
    case 'diff':
      return JSON.stringify([
        r.kind,
        r.selection.repository,
        r.selection.mode,
        r.selection.runId,
        r.selection.commit,
        r.selection.baseRef,
        ...(r.target ? [r.target.sessionId, r.target.binding] : []),
      ])
    case 'browser':
      return 'browser:' + r.tab
    case 'device':
      return 'device'
    case 'terminal':
      return r.kind + ':' + r.terminalId
    case 'pull':
      return JSON.stringify([r.kind, r.repository, r.resourceId])
    case 'side':
      return r.kind + ':' + r.sessionId
    case 'files':
    case 'search':
    case 'git':
    case 'pulls':
    case 'actions':
    case 'history':
    case 'links':
    case 'subagents':
    case 'chats':
    case 'attempts':
    case 'jobs':
    case 'usage':
      return JSON.stringify([r.kind, r.repository])
  }
}
export function validReference(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 4096) return false
  for (const char of value) {
    const point = char.charCodeAt(0)

    if (point < 32 || point === 127) return false
  }

  return true
}

export function checkoutPath(path: string) {
  return (
    validReference(path) &&
    path
      .split('/')
      .every((part) => part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git')
  )
}

export function repositoryPath(path?: string) {
  return path === undefined || path === '.' || path === '' || checkoutPath(path)
}

function validDiff(selection: DiffSelection) {
  if (
    !selection ||
    !['working', 'staged', 'unstaged', 'run', 'branch', 'commit'].includes(selection.mode)
  )
    return false
  if (
    !repositoryPath(selection.repository) ||
    (selection.path !== undefined && !checkoutPath(selection.path))
  )
    return false

  return Object.entries(selection).every(
    ([name, value]) =>
      ['mode', 'repository', 'runId', 'commit', 'baseRef', 'path'].includes(name) &&
      (name === 'repository' || validReference(value)),
  )
}

export function validTab(tab: CodeTab) {
  const r = tab?.resource

  if (
    !r ||
    typeof tab.id !== 'string' ||
    tab.browserAddress !== undefined ||
    tab.searchText !== undefined
  )
    return false
  if (tab.folder !== undefined && tab.folder !== '' && !checkoutPath(tab.folder)) return false
  if (tab.diff !== undefined && !validDiff(tab.diff)) return false
  if (
    [tab.scroll, tab.line, tab.column, tab.hunk, tab.runAt].some(
      (value) => value !== undefined && (!Number.isFinite(value) || value < 0),
    )
  )
    return false
  if (
    (r.kind === 'diff' || r.kind === 'file') &&
    r.target !== undefined &&
    !(r.target && validReference(r.target.sessionId) && validReference(r.target.binding))
  )
    return false
  if (r.kind === 'file') return checkoutPath(r.path) && tab.id === resourceId(r)
  if (r.kind === 'diff') return validDiff(r.selection) && tab.id === resourceId(r)
  if (r.kind === 'browser')
    return (
      typeof r.tab === 'string' &&
      /^[a-f0-9-]{36}$/i.test(r.tab) &&
      ['private', 'task'].includes(r.profile) &&
      tab.id === resourceId(r)
    )
  if (r.kind === 'device') return tab.id === resourceId(r)
  if (r.kind === 'terminal') return false
  if (r.kind === 'side') return validReference(r.sessionId) && tab.id === resourceId(r)

  return (
    [
      'files',
      'search',
      'git',
      'pulls',
      'actions',
      'history',
      'pull',
      'links',
      'subagents',
      'chats',
      'attempts',
      'jobs',
      'usage',
    ].includes(r.kind) &&
    repositoryPath(r.repository) &&
    (r.kind !== 'pull' ||
      (Number.isSafeInteger(r.number) && r.number > 0 && validReference(r.resourceId))) &&
    tab.id === resourceId(r)
  )
}
