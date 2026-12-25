import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { useSession } from '../../api/hooks'
import { keys } from '../../api/queries'
import { copy } from '../../copy'
import { haptics } from '../../kit/haptics'
import { snack } from '../../kit/snack'

import type { Thread } from './threads'

/** Archives a chat, and brings it back on "Urungkan". A Bot moves with its chats. */
export function useArchive() {
  const session = useSession()
  const client = useQueryClient()
  // Hidden while the server is asked, so the row does not slide back in.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const words = copy().chats

  async function set({ id, title }: Thread, archived: boolean) {
    if (!session) return
    const { api, server } = session
    const show = () => setHidden((now) => new Set([...now].filter((other) => other !== id)))

    if (archived) setHidden((now) => new Set(now).add(id))
    try {
      await api.send('PATCH', `/agent/conversations/${encodeURIComponent(id)}/archive`, {
        archived,
        teamId: server.teamId,
      })
      await client.invalidateQueries({ queryKey: keys.conversations(server.id, server.teamId) })
      if (archived)
        snack.show({
          text: words.archived(title),
          undo: () => void set({ id, title } as Thread, false),
        })
    } catch {
      haptics.warning()
      snack.show({ text: words.archiveFailed(title) })
    } finally {
      show()
    }
  }

  return { hidden, archive: (thread: Thread) => void set(thread, true) }
}
