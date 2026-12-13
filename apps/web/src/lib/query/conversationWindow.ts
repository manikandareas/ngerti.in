import { api } from '../../api.ts'
import { queryClient } from './client.ts'
import { queryKeys } from './keys.ts'

import type { AgentConversationDetail } from '../../api'

/** Cached content is never shown before the authenticated server read succeeds. */
export async function readConversationWindow(
  sessionId: string,
  teamId: string | undefined,
  tail: number,
  previous?: Pick<AgentConversationDetail, 'messages' | 'messagesFirstIndex' | 'messageWindow'>,
): Promise<AgentConversationDetail> {
  const known = previous?.messageWindow
  const usable =
    known &&
    known.hashes.length <= 200 &&
    known.hashes.length === previous?.messages.length &&
    known.baseIndex === (previous?.messagesFirstIndex ?? 0)
  const knownMessages = usable ? [known.baseIndex, ...known.hashes].join(':') : undefined
  const fetch = (token?: string) =>
    api.agentGetConversation(sessionId, teamId, {
      tail,
      runtimeState: 'omit',
      window: 1,
      knownMessages: token,
    })
  const detail = await fetch(knownMessages)
  const window = detail.messageWindow

  if (!window || !window.reused) return detail

  const offset = window.baseIndex - (known?.baseIndex ?? 0)

  if (
    !usable ||
    !previous ||
    offset < 0 ||
    offset + window.reused > previous.messages.length ||
    detail.messagesFirstIndex !== window.baseIndex + window.reused ||
    window.hashes.length !== window.reused + detail.messages.length ||
    !window.hashes.slice(0, window.reused).every((hash, i) => hash === known.hashes[offset + i])
  )
    return fetch()

  return {
    ...detail,
    messagesFirstIndex: window.baseIndex,
    messages:
      offset === 0 && window.reused === previous.messages.length && detail.messages.length === 0
        ? previous.messages
        : [...previous.messages.slice(offset, offset + window.reused), ...detail.messages],
  }
}

/** One bounded read cache across Task panes; live state remains owned by its panel. */
export async function readTaskWindow(sessionId: string, teamId: string | undefined, tail: number) {
  if (!teamId) return readConversationWindow(sessionId, teamId, tail)
  const key = queryKeys.taskWindow(teamId, sessionId)

  try {
    const detail = await readConversationWindow(
      sessionId,
      teamId,
      tail,
      queryClient.getQueryData<
        Pick<AgentConversationDetail, 'messages' | 'messagesFirstIndex' | 'messageWindow'>
      >(key),
    )

    if (!detail.activeRun) {
      // Do not retain credentials, run state, or unrelated detail in the shared read cache.
      queryClient.setQueryData(key, {
        messages: detail.messages,
        messagesFirstIndex: detail.messagesFirstIndex,
        messageWindow: detail.messageWindow,
      })
    } else {
      forgetTaskWindow(sessionId, teamId)
    }

    return detail
  } catch (error) {
    forgetTaskWindow(sessionId, teamId)
    throw error
  }
}

export function forgetTaskWindow(sessionId: string, teamId: string | undefined) {
  if (teamId)
    queryClient.removeQueries({ queryKey: queryKeys.taskWindow(teamId, sessionId), exact: true })
}
