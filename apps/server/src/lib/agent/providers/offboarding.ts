import { deprovisionUserSandboxOnOffboard } from '@/lib/agent/sandboxes'
import { logError, logEvent } from '@/lib/observability'

import { recordProviderAuditEvent } from './audit'
import {
  listActiveTeamProviderConnections,
  revokeProviderConnection,
  updateProviderConnectionAccess,
} from './store'

export type MemberOffboardTrigger = {
  actorUserId: string
  via: 'team_removal' | 'team_leave'
}

export type MemberOffboardDeps = {
  listTeamConnections: typeof listActiveTeamProviderConnections
  updateAccess: typeof updateProviderConnectionAccess
  revokeConnection: typeof revokeProviderConnection
  recordAudit: typeof recordProviderAuditEvent
  deprovisionSandbox: (
    teamId: string,
    userId: string,
    reason: 'team_removal' | 'team_leave',
  ) => Promise<unknown>
}

export const defaultMemberOffboardDeps: MemberOffboardDeps = {
  listTeamConnections: listActiveTeamProviderConnections,
  updateAccess: updateProviderConnectionAccess,
  revokeConnection: revokeProviderConnection,
  recordAudit: recordProviderAuditEvent,
  deprovisionSandbox: (teamId, userId, reason) =>
    deprovisionUserSandboxOnOffboard(teamId, userId, reason),
}

export type MemberOffboardSummary = {
  revokedOrgGrants: string[]
  revokedPersonalConnections: string[]
  sandboxDeprovisioned: boolean
}

/**
 * Executed immediately when a member is removed from or leaves a team/org:
 * 1. Strips the departing user from every Org ProviderConnection grant (`userIds` and `managerIds`)
 *    and records an `access_changed` audit event.
 * 2. Revokes the departing user's team-scoped Personal ProviderConnections so no scheduled
 *    Routines can continue firing against the departed team.
 * 3. Halts and removes their per-user VPS sandbox container and queues volume retention/cleanup
 *    according to org policy.
 */
export async function offboardMemberProvidersAndSandbox(
  teamId: string,
  userId: string,
  by: MemberOffboardTrigger,
  deps: MemberOffboardDeps = defaultMemberOffboardDeps,
): Promise<MemberOffboardSummary> {
  const revokedOrgGrants: string[] = []
  const revokedPersonalConnections: string[] = []
  const connections = await deps.listTeamConnections(teamId)

  for (const connection of connections) {
    if (connection.scope === 'org' && connection.access) {
      const hasUser = connection.access.userIds.includes(userId)
      const hasManager = connection.access.managerIds.includes(userId)

      if (!hasUser && !hasManager) continue
      const previousAccess = connection.access
      const nextAccess = {
        everyone: previousAccess.everyone,
        userIds: previousAccess.userIds.filter((id) => id !== userId),
        managerIds: previousAccess.managerIds.filter((id) => id !== userId),
      }
      const updated = await deps.updateAccess(teamId, connection.connectionId, nextAccess)

      if (updated) {
        revokedOrgGrants.push(connection.connectionId)
        await deps.recordAudit({
          connectionId: connection.connectionId,
          teamId,
          ownerId: connection.ownerId,
          scope: connection.scope,
          provider: connection.provider,
          actorUserId: by.actorUserId,
          action: 'access_changed',
          previousAccess,
          nextAccess,
          metadata: { reason: by.via, removedUserId: userId },
        })
      }
    } else if (connection.scope === 'personal' && connection.ownerId === userId) {
      const revoked = await deps.revokeConnection(teamId, connection.connectionId)

      if (revoked) {
        revokedPersonalConnections.push(connection.connectionId)
        await deps.recordAudit({
          connectionId: connection.connectionId,
          teamId,
          ownerId: connection.ownerId,
          scope: connection.scope,
          provider: connection.provider,
          actorUserId: by.actorUserId,
          action: 'revoked',
          metadata: { reason: by.via },
        })
      }
    }
  }

  let sandboxDeprovisioned = false

  try {
    const result = await deps.deprovisionSandbox(teamId, userId, by.via)

    sandboxDeprovisioned = Boolean(result)
  } catch (error) {
    logError('agent.member.offboard_sandbox_failed', error, {
      team_id: teamId,
      user_id: userId,
      via: by.via,
    })
  }

  if (revokedOrgGrants.length || revokedPersonalConnections.length || sandboxDeprovisioned) {
    logEvent('info', 'agent.member.offboarded_providers_and_sandbox', {
      team_id: teamId,
      user_id: userId,
      actor_user_id: by.actorUserId,
      via: by.via,
      revoked_org_grants: revokedOrgGrants.length,
      revoked_personal_connections: revokedPersonalConnections.length,
      sandbox_deprovisioned: sandboxDeprovisioned,
    })
  }

  return {
    revokedOrgGrants,
    revokedPersonalConnections,
    sandboxDeprovisioned,
  }
}
