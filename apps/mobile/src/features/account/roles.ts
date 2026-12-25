// What each team role may do. The server decides; this only hides what it would refuse.
import { useTeamQuery } from '../../api/hooks'

import { keyOf, teamPath } from './query'

export type Role = 'ADMINISTRATOR' | 'EDITOR' | 'VIEWER'
export type Action =
  | 'inviteMember'
  | 'removeMember'
  | 'cancelInvitation'
  | 'connectApp'
  | 'removeTeamSkill'
  | 'forgetTeamMemory'

const ADMIN: readonly Role[] = ['ADMINISTRATOR']
const WRITERS: readonly Role[] = ['ADMINISTRATOR', 'EDITOR']
// Personal things (memories, Skills, logins, sessions) are every role's own.
const ALLOWED: Record<Action, readonly Role[]> = {
  inviteMember: ADMIN,
  removeMember: ADMIN,
  cancelInvitation: ADMIN,
  connectApp: WRITERS,
  removeTeamSkill: ADMIN,
  forgetTeamMemory: WRITERS,
}

/** Nothing until the role is read. */
export const may = (role: Role | undefined, action: Action): boolean =>
  role !== undefined && ALLOWED[action].includes(role)

export type Team = { name: string; role: Role; ownerID?: string }

export const useTeam = () =>
  useTeamQuery({
    key: keyOf('team'),
    read: (api, teamId) => api.get<Team>(teamPath(teamId)),
  })
