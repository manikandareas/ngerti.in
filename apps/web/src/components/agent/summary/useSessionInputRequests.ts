import { useEffect } from 'react'

import { getRuntimeStates, subscribeRuntimeStates } from '../../../lib/agentRuntimeStates.ts'
import { refreshInputRequests, runtimeStatesKey } from '../../../lib/inputRequestRefresh.ts'
import { useAnsweredOnDevice, useInboxListing } from '../../../views/inbox/useInbox.ts'
import { useAgentSessions } from '../../sidebar/agentSessions.ts'

import {
  inputRequestKey,
  openRequestsOf,
  openQuestionsInChannel,
  openQuestionsUnder,
  relatedSessionIds,
} from './sessionInputRequests.ts'

export type LinkedQuestion = { sessionId: string; id: string }

/**
 * The open questions of a session and every agent under it that the viewer may
 * answer, as a Task page and a Bot's chat show them: read from the shared
 * pending listing alone, so they never draw a cached row's old question. Cached
 * rows only say who sits under whom.
 */
export function useSessionInputRequests(
  sessionId: string | null,
  teamId: string,
  channelId?: string,
  linked: readonly LinkedQuestion[] = [],
) {
  // Opening another session shows the last listing at once, and reloads it.
  // Streams, replies, dismissals, focus and runtime changes reload it at once.
  const listing = useInboxListing(teamId, channelId ?? sessionId)
  const pending = listing.data ?? null
  const failed = listing.isError
  const known = useAgentSessions(teamId).data
  const answered = useAnsweredOnDevice()
  const rows = [...(known ?? []), ...(pending ?? [])]
  // Shared sessions: whoever may reply in a conversation may answer its questions.
  const replyable = pending?.filter((conversation) => !conversation.readOnly)
  const own =
    channelId && pending
      ? openQuestionsInChannel(channelId, pending, answered)
      : sessionId && replyable
        ? openQuestionsUnder(sessionId, replyable, known ?? [], answered)
        : []

  const requests = [...own]

  if (!failed && replyable && linked.length) {
    const eligible = new Set(linked.map(({ sessionId, id }) => sessionId + ':' + id))

    for (const question of own) eligible.delete(inputRequestKey(question))
    for (const row of openRequestsOf(replyable)) {
      const item = row.inputRequest

      if (
        !eligible.has(inputRequestKey(row)) ||
        answered.has(item.id) ||
        item.secretName ||
        item.fields ||
        item.category === 'credential' ||
        item.category === 'integration' ||
        item.channelId
      )
        continue
      requests.push(row)
    }
  }

  // A sub-agent starting, stopping or waiting is when it asks or takes an answer.
  useRefreshOnRuntimeChange(
    sessionId
      ? [...relatedSessionIds(sessionId, rows), ...linked.map((row) => row.sessionId)]
          .sort((a, b) => a.localeCompare(b))
          .join(',')
      : '',
  )

  return { requests, failed, loaded: pending !== null }
}

/**
 * Reloads the open questions when one of these sessions (comma-joined, sorted)
 * starts, stops or waits: when a sub-agent asks or takes an answer.
 */
function useRefreshOnRuntimeChange(watched: string) {
  useEffect(() => {
    if (!watched) return
    const ids = watched.split(',')
    let seen = runtimeStatesKey(getRuntimeStates(), ids)

    return subscribeRuntimeStates(() => {
      const next = runtimeStatesKey(getRuntimeStates(), ids)

      if (next === seen) return
      seen = next
      refreshInputRequests()
    })
  }, [watched])
}
