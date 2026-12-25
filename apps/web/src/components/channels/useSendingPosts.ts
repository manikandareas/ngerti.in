import { useMemo, useState } from 'react'

import { stillSending } from './sendingPosts'

import type { AgentPersistedMessage } from '../../api'

const EMPTY_MESSAGES: AgentPersistedMessage[] = []

/** The chat's posts with the viewer's own after them, until the channel returns those too. */
export function useSendingPosts(
  history: AgentPersistedMessage[] = EMPTY_MESSAGES,
  queued: AgentPersistedMessage[] = EMPTY_MESSAGES,
) {
  const stored = useMemo(() => {
    const extra = stillSending(history, queued)

    return extra.length ? [...history, ...extra] : history
  }, [history, queued])
  const [sending, setSending] = useState<AgentPersistedMessage[]>([])
  const pending = stillSending(stored, sending)

  if (pending !== sending) setSending(pending)
  const messages = useMemo(
    () => (pending.length === 0 ? stored : [...stored, ...pending]),
    [stored, pending],
  )

  return { messages, setSending }
}
