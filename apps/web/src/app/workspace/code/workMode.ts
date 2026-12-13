import { useQuery } from '@tanstack/react-query'
import { readDefaultPermissionMode } from '../../../lib/permissionMode'
import { useSyncExternalStore } from 'react'
import { parseAtlasError } from '../../../api/errors'
import {
  composerDraftKey,
  loadComposerDraft,
  newChatDraftKey,
  saveComposerDraft,
} from '../../../components/agent/panel/composerDrafts'
import { api } from '../../../api'
import { useAgentSessions } from '../../../components/sidebar/agentSessions'
import { accountScoped, readAccountStorage, writeAccountStorage } from '../../accountStorage'
import { validCodeDraft } from './codeDraft'
import type { CodeDraft } from './codeDraft'
import type { AgentConversation } from '../../../api/agent-types'

export type WorkMode = 'flow' | 'code'
export type { CodeDraft } from './codeDraft'
type ModeState = {
  mode: WorkMode
  flow: string | null
  code: string | null
  page?: string
  filter?: string
  grouped?: boolean
  draftNumber?: number
  draftId?: string
  drafts: CodeDraft[]
  folded?: string[]
}
const states = new Map<string, ModeState>()
const listeners = new Set<() => void>()
const preference = (teamId: string, paneId: string) =>
  'ngertiin.workMode.v1.' + JSON.stringify([teamId, paneId])
const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function workMode(teamId: string, paneId: string): ModeState {
  const key = preference(teamId, paneId)
  const cached = states.get(accountScoped(key))

  if (cached) return cached
  let state: ModeState = { mode: 'flow', flow: null, code: null, drafts: [] }

  try {
    const value = JSON.parse(readAccountStorage(key) ?? 'null')

    if (
      value &&
      ['flow', 'code'].includes(value.mode) &&
      Array.isArray(value.drafts) &&
      [value.flow, value.code].every((id) => id === null || typeof id === 'string') &&
      value.drafts.every(validCodeDraft)
    ) {
      const drafts: CodeDraft[] = value.drafts.map((draft: CodeDraft, index: number) => ({
        ...draft,
        number: draft.number ?? value.drafts.length - index,
      }))

      state = {
        ...value,
        drafts,
        draftNumber: drafts.reduce(
          (max, draft) => Math.max(max, draft.number),
          Number.isSafeInteger(value.draftNumber) ? value.draftNumber : 0,
        ),
      }
    }
  } catch {
    /* Invalid presentation data must not block navigation. */
  }
  states.set(accountScoped(key), state)

  return state
}

export function setWorkMode(teamId: string, paneId: string, patch: Partial<ModeState>) {
  const prev = workMode(teamId, paneId)
  const state = { ...prev, ...patch }

  if (
    Object.keys(patch).every(
      (key) => prev[key as keyof ModeState] === state[key as keyof ModeState],
    )
  )
    return
  const key = preference(teamId, paneId)

  states.set(accountScoped(key), state)
  writeAccountStorage(key, JSON.stringify(state))
  for (const listener of listeners) listener()
}
export function useWorkMode(teamId: string, paneId: string) {
  return useSyncExternalStore(subscribe, () => workMode(teamId, paneId))
}

export function newCodeDraft(teamId: string, paneId: string, projectId?: string, text?: string) {
  const state = workMode(teamId, paneId)
  const draft: CodeDraft = {
    id: crypto.randomUUID(),
    permissionMode: readDefaultPermissionMode(localStorage),
    number: (state.draftNumber ?? 0) + 1,
    projectId,
    inheritCheckout: !!projectId,
    selection: { mode: 'root' },
  }

  if (text)
    saveComposerDraft(newChatDraftKey(teamId, 'code:' + draft.id), {
      text,
      filePaths: [],
      folderPaths: [],
    })
  setWorkMode(teamId, paneId, {
    mode: 'code',
    code: null,
    draftNumber: draft.number,
    draftId: draft.id,
    drafts: [draft, ...state.drafts],
  })
}
export function updateCodeDraft(teamId: string, paneId: string, draft: CodeDraft) {
  const state = workMode(teamId, paneId)

  setWorkMode(teamId, paneId, {
    drafts: state.drafts.map((row) => (row.id === draft.id ? draft : row)),
  })
}
export function showComparison(teamId: string, paneId: string, draftId: string, id: string) {
  const state = workMode(teamId, paneId)
  const draft = state.drafts.find((item) => item.id === draftId)

  if (draft) updateCodeDraft(teamId, paneId, { ...draft, comparisonId: id })
}
export function draftSurface(teamId: string, paneId: string) {
  const current = workMode(teamId, paneId)

  return current.mode === 'code' && current.draftId ? 'code:' + current.draftId : 'flow'
}
export function newWork(teamId: string | null | undefined, paneId: string) {
  if (!teamId) return
  const state = workMode(teamId, paneId)

  if (state.mode === 'code') newCodeDraft(teamId, paneId, state.filter)
  else setWorkMode(teamId, paneId, { flow: null, page: undefined })

  return draftSurface(teamId, paneId)
}

export function taskMode(
  task: Pick<AgentConversation, 'taskMode' | 'workspace' | 'kind' | 'avatar'>,
): WorkMode {
  if (task.kind === 'channel' || task.avatar) return 'flow'

  return task.taskMode ?? (task.workspace?.projectId ? 'code' : 'flow')
}

// An optimistic first turn stays in its original host until the binding is visible.
const preparing = new Map<string, string>()
const requestedDiffs = new Map<string, { sessionId: string; runId?: string; expires: number }>()

export function requestCodeDiff(teamId: string, paneId: string, sessionId: string, runId?: string) {
  requestedDiffs.set(accountScoped(preference(teamId, paneId)), {
    sessionId,
    runId,
    expires: Date.now() + 60_000,
  })
}
export function takeCodeDiff(teamId: string, paneId: string, sessionId: string) {
  const key = accountScoped(preference(teamId, paneId))
  const value = requestedDiffs.get(key)

  if (value?.sessionId !== sessionId) return
  requestedDiffs.delete(key)
  if (value.expires > Date.now()) return value
}

export function openingCodeTask(
  teamId: string,
  paneId: string,
  sessionId: string,
  draft: CodeDraft,
) {
  const draftId = draft.id

  updateCodeDraft(teamId, paneId, { ...draft, launching: sessionId })
  preparing.set(accountScoped(JSON.stringify([teamId, sessionId])), draftId)
  if (preparing.size > 128) preparing.delete(preparing.keys().next().value!)
}
export function openingDraft(teamId: string, sessionId: string) {
  return preparing.get(accountScoped(JSON.stringify([teamId, sessionId])))
}
export function forgetOpening(teamId: string, sessionId: string) {
  preparing.delete(accountScoped(JSON.stringify([teamId, sessionId])))
}

// The server owns the admission receipt. A transport failure alone never makes
// a draft safe to send again, including after a cold reload.
export function finishOpening(
  teamId: string,
  paneId: string,
  sessionId: string,
  admitted: boolean,
) {
  const saved = workMode(teamId, paneId)
  const draft = saved.drafts.find((row) => row.launching === sessionId)

  if (!draft) return
  forgetOpening(teamId, sessionId)
  if (admitted) {
    setWorkMode(teamId, paneId, {
      drafts: saved.drafts.filter((row) => row.id !== draft.id),
      draftId: saved.draftId === draft.id ? undefined : saved.draftId,
    })
    const key = newChatDraftKey(teamId, 'code:' + draft.id)
    const stash = loadComposerDraft('stash:' + key)
    const empty = { text: '', filePaths: [], folderPaths: [] }

    if (stash) {
      const next = 'stash:' + composerDraftKey(teamId, sessionId)

      if (!loadComposerDraft(next)) {
        saveComposerDraft(next, stash)
        if (loadComposerDraft(next)) saveComposerDraft('stash:' + key, empty)
      }
    }
    saveComposerDraft(key, empty)
  } else {
    updateCodeDraft(teamId, paneId, { ...draft, launching: undefined })
  }

  return draft.id
}

export async function checkOpening(teamId: string, paneId: string, sessionId: string) {
  if (!workMode(teamId, paneId).drafts.some((draft) => draft.launching === sessionId)) return
  try {
    const task = await readTask(teamId, sessionId)

    if (task.workspace?.projectId) {
      finishOpening(teamId, paneId, sessionId, true)

      return 'accepted'
    }
  } catch (error) {
    if (parseAtlasError(error).code === 'not_found') {
      if (finishOpening(teamId, paneId, sessionId, false)) return 'rejected'

      return
    }
  }

  return 'unknown'
}

export async function readTask(teamId: string, sessionId: string) {
  return api.agentGetConversation(sessionId, teamId, {
    tail: 1,
    messages: 'omit',
    runtimeState: 'omit',
  })
}
export function useWorkTarget(
  teamId: string,
  paneId: string,
  sessionId: string | null,
  mainPage: boolean,
) {
  const state = useWorkMode(teamId, paneId)
  const sessions = useAgentSessions(teamId, false)
  const listed = sessions.data?.find((row) => row.sessionId === sessionId)
  const pending = sessionId && openingDraft(teamId, sessionId)
  const detail = useQuery({
    queryKey: ['work-target', accountScoped(teamId), sessionId],
    queryFn: () => readTask(teamId, sessionId!),
    enabled: Boolean(teamId && sessionId && !mainPage && !listed && !pending && sessions.isFetched),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const task = listed ?? detail.data
  const mode = mainPage
    ? 'flow'
    : !sessionId
      ? state.mode
      : pending && !task?.workspace?.projectId
        ? 'code'
        : task
          ? taskMode(task)
          : undefined

  return { mode, task, state, pending, error: detail.isError || (sessions.isError && !sessionId) }
}
