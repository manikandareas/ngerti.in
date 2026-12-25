import { useTeamQuery } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { useServer } from '../../api/use-server'

/** The Full Access switch of one agent conversation. */
export function useFullAccess(sessionId: string | undefined) {
  const active = useServer()
  const key = (server: string) => [...keys.conversation(server, sessionId ?? ''), 'bypass'] as const
  const { data } = useTeamQuery({
    key,
    read: async (api) =>
      (await api.get<{ bypass: boolean }>('/agent/auto-mode/bypass', { sessionId })).bypass,
    enabled: sessionId !== undefined,
  })

  return {
    on: data ?? false,
    known: data !== undefined,
    set: async (on: boolean) => {
      if (!active) return
      const { bypass } = await active.api.send<{ bypass: boolean }>(
        'PUT',
        '/agent/auto-mode/bypass',
        { sessionId, bypass: on },
      )

      queryClient.setQueryData(key(active.server.id), bypass)
    },
  }
}
