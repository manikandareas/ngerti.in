import { useSyncExternalStore } from 'react'

import { accountScoped, readAccountStorage, writeAccountStorage } from '../app/accountStorage.ts'

import type { Project, WorkspaceSelection } from './projectRegistry.ts'
import type { AgentStartArgs } from '../api/agent-chat-types.ts'


/*
 * Legacy local folders remain until their server registration is acknowledged.
 * The next task draft also carries the selected registered Project.
 */
const storageKey = (teamId: string) => `ngertiin.taskProjects.${teamId}`
const added = new Map<string, string[]>()
const listeners = new Set<() => void>()
let scratchScope: string | null = null
let next: {
  scope: string
  path: string
  project?: Project
  selection?: WorkspaceSelection
} | null = null

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function parseProjects(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]')

    return Array.isArray(value) ? value.filter((path) => typeof path === 'string') : []
  } catch {
    return []
  }
}

export function addedProjects(teamId: string): string[] {
  const key = accountScoped(storageKey(teamId))
  let list = added.get(key)

  if (!list) {
    list = parseProjects(readAccountStorage(storageKey(teamId)))
    added.set(key, list)
  }

  return list
}

function save(teamId: string, list: string[]) {
  added.set(accountScoped(storageKey(teamId)), list)
  writeAccountStorage(storageKey(teamId), JSON.stringify(list))
  emit()
}

export function addProject(teamId: string, path: string) {
  if (!addedProjects(teamId).includes(path)) save(teamId, [...addedProjects(teamId), path])
}

export function removeProject(teamId: string, path: string) {
  save(
    teamId,
    addedProjects(teamId).filter((p) => p !== path),
  )
}

/** The project the next new task starts in: set by a project's "+", cleared by plain New task. */
export function startNextTaskIn(teamId: string, path: string | null, project?: Project) {
  scratchScope = null
  next = path
    ? {
        scope: accountScoped(storageKey(teamId)),
        path,
        project,
        ...(project ? { selection: { mode: project.settings.workspaceMode ?? 'root' } } : {}),
      }
    : null
  emit()
}
export function nextScratchEnabled(teamId: string | undefined) {
  return Boolean(teamId && scratchScope === accountScoped(storageKey(teamId)))
}
export function useNextScratch(teamId: string | undefined) {
  return useSyncExternalStore(subscribe, () => nextScratchEnabled(teamId))
}
export function selectNextScratch(teamId: string, enabled: boolean) {
  scratchScope = enabled ? accountScoped(storageKey(teamId)) : null
  if (enabled) next = null
  emit()
}

export function nextTaskProject(teamId: string | undefined): string | null {
  return next && teamId && next.scope === accountScoped(storageKey(teamId)) ? next.path : null
}

export type RuntimeComputerCandidate =
  | string
  | {
      id?: string
      ref?: { ownerId?: string; deviceId?: string }
      local?: { ownerUserId?: string; deviceId?: string }
    }

export function projectMatchesRuntime(project: Project, runtime: RuntimeComputerCandidate) {
  let candidateId: string

  if (typeof runtime === 'string') {
    candidateId = runtime
  } else {
    if (runtime.ref?.ownerId && runtime.ref.deviceId) {
      return (
        runtime.ref.ownerId === project.computer.ownerId &&
        runtime.ref.deviceId === project.computer.deviceId
      )
    }
    if (
      runtime.local?.ownerUserId === project.computer.ownerId &&
      runtime.local.deviceId === project.computer.deviceId
    ) {
      return true
    }
    if (!runtime.id) return false
    candidateId = runtime.id
  }
  const prefix = `local_${project.computer.ownerId}_${project.computer.deviceId}`

  return candidateId === prefix || candidateId.startsWith(`${prefix}_`)
}

export function nextRegisteredProject(teamId: string | undefined): Project | undefined {
  return nextTaskProject(teamId) ? next?.project : undefined
}

export function useNextRegisteredProject(teamId: string | undefined) {
  return useSyncExternalStore(subscribe, () => nextRegisteredProject(teamId))
}

export function useNextWorkspaceSelection(teamId: string | undefined) {
  return useSyncExternalStore(subscribe, () =>
    nextTaskProject(teamId) ? next?.selection : undefined,
  )
}

export function selectNextWorkspace(teamId: string, selection: WorkspaceSelection) {
  if (next && nextRegisteredProject(teamId)) {
    next = { ...next, selection }
    emit()
  }
}

/** Legacy drafts retain their original behavior; a registered project never silently detaches. */
export function pickNextTaskAgent(teamId: string | undefined, onThisComputer: boolean) {
  if (teamId && !onThisComputer && nextTaskProject(teamId) && !nextRegisteredProject(teamId))
    startNextTaskIn(teamId, null)
}

/** Takes the folder the task being started works in; only an agent on a computer has folders. */
export function takeNextTaskWorkspace(
  teamId: string | undefined,
  onThisComputer: boolean,
): AgentStartArgs['workspace'] {
  if (teamId && onThisComputer && nextScratchEnabled(teamId)) {
    startNextTaskIn(teamId, null)

    return { kind: 'folder', path: '/', scratch: true }
  }
  const path = nextTaskProject(teamId)

  if (!path || !onThisComputer || !teamId) return undefined
  const project = nextRegisteredProject(teamId)
  const selection = next?.selection

  startNextTaskIn(teamId, null)

  return { kind: 'folder' as const, path, ...(project ? { projectId: project.id, selection } : {}) }
}

export function useAddedProjects(teamId: string): string[] {
  return useSyncExternalStore(subscribe, () => addedProjects(teamId))
}

export function useNextTaskProject(teamId: string | undefined): string | null {
  return useSyncExternalStore(subscribe, () => nextTaskProject(teamId))
}

/** A folder's own name, as the sidebar lists its project. */
export function projectName(path: string): string {
  return path.split(/[\\/]/).findLast(Boolean) ?? path
}

/** The folder a clone lands in: the repository's name, as `git clone` would pick it. */
export function cloneFolderName(source: string): string {
  return (
    source
      .trim()
      .split(/[/\\:]/)
      .findLast(Boolean)
      ?.replace(/\.git$/, '') ?? ''
  )
}
