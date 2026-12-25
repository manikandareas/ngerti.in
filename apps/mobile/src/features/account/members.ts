// Anggota: who is in the team and who is invited.
import { useMemo } from 'react'

import { useSession, useTeamQuery } from '../../api/hooks'

import { keyOf, statusOf, teamPath, useAct } from './query'
import { may, useTeam } from './roles'

import type { Role } from './roles'

type Member = { id: string; name: string; email: string; avatarURL: string; role: Role }
type Invitation = {
  id: string
  inviteeEmail: string
  role: Role
  invitedAt: string
  acceptedAt?: string
  rejectedAt?: string
  /** Given to an Administrator only. */
  inviteUrl?: string
}
type Viewer = { userId?: string; role?: Role; ownerId?: string }

export const memberRows = (members: readonly Member[], { userId, role, ownerId }: Viewer) =>
  members.map(({ id, name, email, avatarURL, role: theirs }) => ({
    id,
    name,
    email,
    photo: avatarURL || undefined,
    role: theirs,
    isYou: id === userId,
    canRemove: may(role, 'removeMember') && id !== userId && id !== ownerId,
  }))

export const pendingRows = (invitations: readonly Invitation[], role: Role | undefined) =>
  invitations
    .filter((row) => !row.acceptedAt && !row.rejectedAt)
    .map(({ id, inviteeEmail, role: theirs, invitedAt, inviteUrl }) => ({
      id,
      email: inviteeEmail,
      role: theirs,
      invitedAt,
      link: inviteUrl,
      canCancel: may(role, 'cancelInvitation'),
    }))

export function useMembers() {
  const members = useTeamQuery({
    key: keyOf('members'),
    read: async (api, teamId) =>
      (await api.get<{ members: Member[] }>(`${teamPath(teamId)}/members`)).members,
  })
  const invitations = useTeamQuery({
    key: keyOf('invitations'),
    read: async (api, teamId) =>
      (await api.get<{ invitations: Invitation[] }>(`${teamPath(teamId)}/invitations`)).invitations,
  })
  const team = useTeam().data
  const userId = useSession()?.server.user.id
  const act = useAct()
  const rows = useMemo(
    () => memberRows(members.data ?? [], { userId, role: team?.role, ownerId: team?.ownerID }),
    [members.data, userId, team],
  )
  const pending = useMemo(
    () => pendingRows(invitations.data ?? [], team?.role),
    [invitations.data, team],
  )

  return {
    status: statusOf(members, invitations),
    rows,
    pending,
    canInvite: may(team?.role, 'inviteMember'),
    refetch: (): Promise<unknown> => Promise.all([members.refetch(), invitations.refetch()]),
    /** `link` is for sharing another way, above all when no email went out. */
    async invite(email: string, role: Role): Promise<{ link?: string; emailSent: boolean }> {
      const { invitation, emailSent } = await act('invitations', (api, teamId) =>
        api.send<{ invitation: Invitation; emailSent: boolean }>(
          'POST',
          `${teamPath(teamId)}/invitations`,
          { inviteeEmail: email.trim(), role },
        ),
      )

      return { link: invitation.inviteUrl, emailSent }
    },
    remove: (id: string): Promise<void> =>
      act('members', (api, teamId) =>
        api.send('DELETE', `${teamPath(teamId)}/members/${encodeURIComponent(id)}`),
      ),
    cancel: (id: string): Promise<void> =>
      act('invitations', (api, teamId) =>
        api.send('DELETE', `${teamPath(teamId)}/invitations/${encodeURIComponent(id)}`),
      ),
  }
}
