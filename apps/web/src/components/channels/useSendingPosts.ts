import { useEffect, useMemo, useState } from 'react'

import { stillSending } from './sendingPosts'

import type { AgentPersistedMessage } from '../../api'

const EMPTY_MESSAGES: AgentPersistedMessage[] = []

/** The chat's posts with the viewer's own after them, until the channel returns those too. */
export function useSendingPosts(
  history: AgentPersistedMessage[] = EMPTY_MESSAGES,
  queued: AgentPersistedMessage[] = EMPTY_MESSAGES,
  awaitingRuntime = false,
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

  // The transcript can acknowledge the post before the runtime event arrives.
  // Only bridge that exact post, never a failed send or an older conversation.
  const pendingId = pending.at(-1)?.id ?? queued.at(-1)?.id
  const [handoff, setHandoff] = useState<string>()
  const acknowledged = history.at(-1)?.id === handoff ? handoff : undefined
  const next = awaitingRuntime ? pendingId ?? acknowledged : undefined

  if (handoff !== next) setHandoff(next)

  useEffect(() => {
    if (!handoff || pendingId) return
    // Bound the wait for a missing runtime event to one queue recovery interval.
    const timer = setTimeout(() => setHandoff(undefined), 2_000)

    return () => clearTimeout(timer)
  }, [handoff, pendingId])

  return { messages, setSending, pendingPost: Boolean(pendingId ?? next) }
}
