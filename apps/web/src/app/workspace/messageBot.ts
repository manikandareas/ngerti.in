import { accountScoped } from '../accountStorage'

import { draftSurface, newCodeDraft, workMode } from './code/workMode'

import type { WorkspaceActions } from './store/workspaceStore'

const focusEvent = 'ngertiin:focus-bot-chat'
let requested: string | undefined
const scope = (teamId: string, paneId: string) => accountScoped(JSON.stringify([teamId, paneId]))

export function messageBot(
  teamId: string,
  paneId: string,
  actions: Pick<WorkspaceActions, 'openBotChat'>,
) {
  requested = scope(teamId, paneId)
  // The visible DM can keep its scroll, unsent attachments and editor instance.
  window.dispatchEvent(new Event(focusEvent))
  if (requested) actions.openBotChat(teamId)
}

export function listenForBotFocus(
  teamId: string,
  paneId: string,
  editor: () => HTMLElement | null,
) {
  const focus = () => {
    if (requested !== scope(teamId, paneId)) return
    const element = editor()

    if (!element || element.closest('[inert]')) return
    requested = undefined
    requestAnimationFrame(() => element.focus({ preventScroll: true }))
  }

  focus()
  window.addEventListener(focusEvent, focus)

  return () => window.removeEventListener(focusEvent, focus)
}

export function newWorkspaceConversation(
  teamId: string | null | undefined,
  paneId: string,
  actions: Pick<WorkspaceActions, 'selectSession' | 'openBotChat'>,
) {
  if (!teamId) return
  const state = workMode(teamId, paneId)

  if (state.mode === 'flow') return messageBot(teamId, paneId, actions)
  newCodeDraft(teamId, paneId, state.filter)
  actions.selectSession(null, { teamId, draftSurface: draftSurface(teamId, paneId) })
}
