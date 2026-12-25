// The stored messages of a chat. The query holds the newest ones; older pages are kept here.
import { replaceEqualDeep } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import { useSession } from '../../api/hooks'

import { WINDOW, pathOf } from './read'

import type { Detail } from './read'
import type {
  AgentConversationMessagesPage,
  AgentPersistedMessage,
} from '../../../../web/src/api/agent-types'

type History = {
  /** The read that `messages` ends with. */
  window?: Detail
  messages: AgentPersistedMessage[]
  /** Where the first message is in the whole conversation. */
  from: number
}

export const NONE: History = { messages: [], from: 0 }

/** Puts the newest messages after the older ones. An unchanged message stays the same object. */
export function joinWindow(old: History, window: Detail): History {
  const { messages, pendingPosts = [], messagesFirstIndex = 0, sessionId } = window
  const before = old.window?.sessionId === sessionId ? old.messages : []
  const known = new Map(before.map((message) => [message.id, message]))
  const stored = new Set(messages.map(({ id }) => id))
  const newest = [...messages, ...pendingPosts.filter(({ id }) => !stored.has(id))].map((message) =>
    replaceEqualDeep(known.get(message.id), message),
  )
  const meets = before.findIndex(({ id }) => id === newest.at(0)?.id)

  return meets < 0
    ? { window, messages: newest, from: messagesFirstIndex }
    : { window, messages: [...before.slice(0, meets), ...newest], from: old.from }
}

/** `before` is where the page was asked for. */
export function joinOlder(
  old: History,
  before: number,
  { messages, firstIndex }: AgentConversationMessagesPage,
): History {
  if (old.from !== before) return old
  const known = new Set(old.messages.map(({ id }) => id))

  return {
    ...old,
    messages: [...messages.filter(({ id }) => !known.has(id)), ...old.messages],
    from: messages.length ? firstIndex : 0,
  }
}

export function useHistory(id: string, window: Detail | undefined) {
  const session = useSession()
  const [kept, setHistory] = useState(NONE)
  const [loading, setLoading] = useState(false)
  // Joined in this same pass: whoever sees the new read also sees its messages.
  const history = window && kept.window !== window ? joinWindow(kept, window) : kept

  if (history !== kept) setHistory(history)
  const { messages, from } = history.window?.sessionId === id ? history : NONE
  const load = useCallback(() => {
    if (!session || from <= 0) return
    const { api, server } = session

    setLoading(true)
    api
      .get<AgentConversationMessagesPage>(pathOf(id, '/messages'), {
        teamId: server.teamId,
        before: from,
        limit: WINDOW,
        window: 1,
      })
      .then((page) => setHistory((old) => joinOlder(old, from, page)))
      // The next pull asks again.
      .catch(() => undefined)
      .finally(() => setLoading(false))
  }, [session, id, from])

  return { messages, older: { more: from > 0, loading, load } }
}
