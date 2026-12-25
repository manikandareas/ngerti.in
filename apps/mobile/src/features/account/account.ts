// Akun: the person here, signing out, and asking for the account to be deleted.
import { useTeamQuery } from '../../api/hooks'
import { servers } from '../../api/servers'
import { useServer } from '../../api/use-server'

import { keyOf, statusOf, useAct } from './query'
import { useTeam } from './roles'

type Me = { id: string; name: string; email: string; avatarURL: string }
type Deletion = {
  request: {
    status: 'requested' | 'in_progress' | 'completed'
    requestedAt: string
    dueAt: string
  } | null
}

/** The server asks for one of the two, and for the word `DELETE`, which the screen collects. */
export type Proof = { password: string } | { code: string }

export function useAccount() {
  const me = useTeamQuery({
    key: keyOf('me'),
    read: (api) => api.get<Me>('/auth/me'),
  })
  const deletion = useTeamQuery({
    key: keyOf('deletion'),
    read: (api) => api.get<Deletion>('/auth/account-deletion'),
  })
  const team = useTeam()
  const server = useServer()?.server
  const act = useAct()

  return {
    status: statusOf(me, team, deletion),
    person: me.data && {
      name: me.data.name,
      email: me.data.email,
      photo: me.data.avatarURL || undefined,
    },
    role: team.data?.role,
    teamName: team.data?.name,
    /** Set once deletion was asked for. */
    deletion: deletion.data?.request ?? undefined,
    refetch: (): Promise<unknown> =>
      Promise.all([me.refetch(), team.refetch(), deletion.refetch()]),

    /** Ends the session and forgets this server on the phone. */
    signOut: async (): Promise<void> => {
      if (server) await servers.remove(server.id)
    },

    /** Emails the code that `requestDeletion` takes. */
    sendDeletionCode: (): Promise<void> =>
      act('me', async (api) => {
        if (!me.data) throw new Error('The account is not read yet.')
        await api.send('POST', '/auth/email/request-code', { email: me.data.email })
      }),

    /**
     * Rejects with `reauth_required` when two-step sign-in is on and this session is old:
     * confirm with `reauth`, then call again.
     */
    requestDeletion: (proof: Proof): Promise<void> =>
      act('deletion', async (api) => {
        await api.send('POST', '/auth/account-deletion', { confirmation: 'DELETE', ...proof })
      }),

    /** A code from the authenticator app, or a recovery code. */
    reauth: (code: string): Promise<void> =>
      act('me', async (api) => {
        await api.send('POST', '/auth/mfa/reauth', { code })
      }),
  }
}
