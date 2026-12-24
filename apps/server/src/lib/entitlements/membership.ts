import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { inTokenTeamScope } from '@/lib/identity/token-team-scope'
import { isCloud } from '@/lib/instance/cloud'

export async function membershipEpoch(teamId: string, userId: string) {
  if (!ObjectId.isValid(userId) || !ObjectId.isValid(teamId) || !inTokenTeamScope(teamId))
    return null
  const _id = new ObjectId(userId)
  const live = { deletedAt: { $exists: false } } as const
  const [team, user] = await Promise.all([
    teams().findOne(
      { _id: new ObjectId(teamId), ...live, members: { $elemMatch: { userId: _id, ...live } } },
      { projection: { 'members.$': 1 } },
    ),
    users().findOne({ _id, ...live }, { projection: { _id: 1 } }),
  ])

  return user ? (team?.members[0]?.joinedAt?.getTime() ?? null) : null
}

export async function requireCurrentActors(
  teamId: string | undefined,
  actors: string[],
  issuedAt?: Date,
) {
  if (!isCloud()) return
  if (teamId && actors.length && (!issuedAt || Number.isFinite(issuedAt.getTime()))) {
    const epochs = await Promise.all([...new Set(actors)].map((id) => membershipEpoch(teamId, id)))

    if (epochs.every((epoch) => epoch !== null && (!issuedAt || epoch <= issuedAt.getTime())))
      return
  }
  throw new AppError(403, 'access_denied', 'Workspace access has changed')
}

// Single application replica. Close interactive streams promptly after the
// membership commit. Periodic database checks also cover other writers.
type Listener = { userId: string; close: () => void }
const listeners = new Map<string, Set<Listener>>()

export function onRemoval(teamId: string, userId: string, close: () => void) {
  const team = listeners.get(teamId) ?? new Set<Listener>()
  const listener = { userId, close }

  team.add(listener)
  listeners.set(teamId, team)

  return () => {
    team.delete(listener)
    if (!team.size) listeners.delete(teamId)
  }
}

export function disconnectRemovedMember(teamId: string, userId?: string) {
  for (const listener of listeners.get(teamId) ?? []) {
    if (!userId || listener.userId === userId) listener.close()
  }
}
