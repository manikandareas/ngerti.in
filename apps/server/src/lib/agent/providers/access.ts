import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { isManagedConnection } from '@/lib/managed-ai/catalog'
import { managedSource } from '@/lib/managed-ai/connection'

import { findProviderConnection, listActiveTeamProviderConnections } from './store'

import type { ProviderConnection } from './types'
import type { NgertiinTeamRole } from '@/lib/identity/types'

export type ProviderAccessNeeded = 'use' | 'manage'

export type ProviderAccessDeps = {
  getRole: (actorId: string, teamId: string) => Promise<NgertiinTeamRole | null>
  findConnection: typeof findProviderConnection
  listTeamConnections: typeof listActiveTeamProviderConnections
}

export const defaultProviderAccessDeps: ProviderAccessDeps = {
  getRole: async (actorId, teamId) => (await getTeamMembership(actorId, teamId))?.role ?? null,
  findConnection: findProviderConnection,
  listTeamConnections: listActiveTeamProviderConnections,
}

export function canManageProviderConnection(
  connection: ProviderConnection,
  actorId: string,
  role: NgertiinTeamRole | null,
): boolean {
  if (!role || connection.managed) return false
  if (connection.scope === 'personal') return connection.ownerId === actorId

  return (
    connection.ownerId === actorId ||
    role === 'ADMINISTRATOR' ||
    Boolean(connection.access?.managerIds.includes(actorId))
  )
}

export function canUseProviderConnection(
  connection: ProviderConnection,
  actorId: string,
  role: NgertiinTeamRole | null,
): boolean {
  if (!role) return false
  if (connection.scope === 'personal') return connection.ownerId === actorId

  if (connection.ownerId === actorId) return true
  const access = connection.access

  if (!access) return false

  return access.everyone || access.managerIds.includes(actorId) || access.userIds.includes(actorId)
}

function assertProviderGrant(
  connection: ProviderConnection,
  needed: ProviderAccessNeeded,
  usable: boolean,
  manageable: boolean,
): void {
  if (needed === 'manage' && !manageable) {
    throw new AppError(
      usable ? 403 : 404,
      usable ? 'provider_manage_forbidden' : 'provider_not_found',
      usable
        ? 'You do not have permission to manage this provider connection'
        : 'Provider connection not found',
    )
  }
  if (needed === 'use' && !usable && !manageable) {
    throw new AppError(404, 'provider_not_found', 'Provider connection not found')
  }
  if (connection.status === 'revoked' || connection.archivedAt) {
    throw new AppError(403, 'provider_access_revoked', 'This provider connection has been revoked')
  }
  if (needed === 'use' && !usable) {
    throw new AppError(
      403,
      'provider_access_denied',
      'You do not have access to use this provider connection',
    )
  }
}

/**
 * Server-side authorization gate for ProviderConnection use and management:
 * - Rechecks active team membership on every call.
 * - Personal connections are strictly `actorId === connection.ownerId` (team admins never inherit access).
 * - Org connections grant use to owner, managers, or users granted via `everyone` / `userIds`.
 */
export async function requireProviderAccess(
  actorId: string,
  teamId: string,
  connectionId: string,
  needed: ProviderAccessNeeded,
  deps: ProviderAccessDeps = defaultProviderAccessDeps,
): Promise<{ connection: ProviderConnection; canManage: boolean }> {
  const role = await deps.getRole(actorId, teamId)

  if (!role) throw new AppError(403, 'forbidden', 'You are not a member of this team')
  if (isManagedConnection(connectionId)) {
    const managed = needed === 'use' ? await managedSource(actorId, teamId) : undefined

    if (managed?.connectionId !== connectionId)
      throw new AppError(404, 'provider_not_found', 'Provider connection not found')

    return { connection: managed, canManage: false }
  }
  const connection = await deps.findConnection(teamId, connectionId, { includeArchived: true })

  if (!connection) {
    throw new AppError(404, 'provider_not_found', 'Provider connection not found')
  }

  const manageable = canManageProviderConnection(connection, actorId, role)
  const usable = canUseProviderConnection(connection, actorId, role)

  assertProviderGrant(connection, needed, usable, manageable)

  return { connection, canManage: manageable }
}

/** A member lost a key they were using: their grant, or their membership of its team. */
export const providerAccessRevoked = (): AppError =>
  new AppError(
    403,
    'provider_access_revoked',
    'Your access to this provider connection was removed',
  )

/**
 * `use` access to the connection a conversation or Routine is already bound to. Its member
 * has seen that connection, so a removed grant reads as revoked instead of missing.
 */
export async function requireBoundProviderAccess(
  actorId: string,
  teamId: string,
  connectionId: string,
  deps: ProviderAccessDeps = defaultProviderAccessDeps,
): Promise<{ connection: ProviderConnection; canManage: boolean }> {
  try {
    return await requireProviderAccess(actorId, teamId, connectionId, 'use', deps)
  } catch (error) {
    if (error instanceof AppError && error.code === 'provider_not_found')
      throw providerAccessRevoked()
    throw error
  }
}

/** Returns visible Org connections the user may use or manage plus the user's own Personal connections. */
export async function listVisibleProviderConnections(
  actorId: string,
  teamId: string,
  deps: ProviderAccessDeps = defaultProviderAccessDeps,
): Promise<{ connection: ProviderConnection; canManage: boolean; canUse: boolean }[]> {
  const role = await deps.getRole(actorId, teamId)

  if (!role) return []
  const all = await deps.listTeamConnections(teamId)

  return all
    .filter((connection) => connection.status !== 'revoked' && !connection.archivedAt)
    .flatMap((connection) => {
      const canManage = canManageProviderConnection(connection, actorId, role)
      const canUse = canUseProviderConnection(connection, actorId, role)

      if (!canUse && !canManage) return []

      return [{ connection, canManage, canUse }]
    })
}
