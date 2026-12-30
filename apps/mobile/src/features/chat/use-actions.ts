// What someone can do in a chat besides reading it.
import { randomUUID } from 'expo-crypto'
import { useCallback } from 'react'

import { ApiError } from '../../api/client'
import { keys, queryClient } from '../../api/queries'
import { stop as abort } from '../../api/turn'
import { copy } from '../../copy'
import { snack } from '../../kit/snack'

import { outbox } from './outbox'
import { pathOf, queueKey, readChat } from './read'

import type { Place } from './read'
import type { Outgoing } from './types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'

const STOP_TRIES = 8
const STOP_WAIT_MS = 1_500

export function useActions(
  place: Place | null,
  id: string,
  known: ReadonlyMap<string, AgentConversation>,
) {
  return {
    unqueue: useCallback(
      async (message: string) => {
        if (!place) return
        const { api, server } = place

        await api.send(
          'DELETE',
          `${pathOf(id, '/queue/')}${encodeURIComponent(message)}?teamId=${encodeURIComponent(server.teamId)}`,
        )
        await queryClient.invalidateQueries({ queryKey: queueKey(server.id, id) })
      },
      [place, id],
    ),
    send: useCallback(
      ({ text, files, mentions, reply, workId }: Outgoing) =>
        outbox.add({
          id: randomUUID(),
          streamId: randomUUID(),
          sessionId: id,
          text,
          files,
          mentions,
          workId,
          reply,
          at: Date.now(),
        }),
      [id],
    ),
    retry: useCallback(
      (draft: string) => {
        const found = outbox.list(id).find((one) => one.id === draft)

        if (found) void outbox.add(found).catch(() => snack.show({ text: copy().chat.notSent }))
      },
      [id],
    ),
    discard: useCallback((draft: string) => outbox.remove(draft), []),
    steer: useCallback(
      async (text: string, agent = id) => {
        if (!place) return
        const { api, server } = place

        await api.send(
          'POST',
          `${pathOf(agent, '/steer')}?teamId=${encodeURIComponent(server.teamId)}`,
          { text },
        )
      },
      [place, id],
    ),
    stop: useCallback(
      async (agent = id) => {
        if (place) await stopReply({ ...place, id: agent }, known.get(agent)?.activeRun?.streamId)
      },
      [place, id, known],
    ),
  }
}

/** Resolves only when the server says that the reply stopped, or had already ended. */
async function stopReply({ api, server, id }: Place, streamId?: string): Promise<void> {
  const teamId = encodeURIComponent(server.teamId)

  try {
    if (streamId) await abort(api, streamId)
    else await api.send('POST', `${pathOf(id, '/cancel-runtime')}?teamId=${teamId}`, {})
  } catch (error) {
    // Nothing runs under this name any more; the check below tells.
    if (!(error instanceof ApiError) || error.status !== 404) throw error
  }
  // Asking it to stop is not yet stopping.
  for (let i = 0; i < STOP_TRIES; i++) {
    const now = await readChat(api, server.teamId, id)

    if (!now.activeRun || (streamId && now.activeRun.streamId !== streamId)) {
      await queryClient.invalidateQueries({
        queryKey: keys.conversations(server.id, server.teamId),
      })

      return
    }
    await new Promise((resolve) => setTimeout(resolve, STOP_WAIT_MS))
  }
  throw new Error('The reply has not stopped yet.')
}
