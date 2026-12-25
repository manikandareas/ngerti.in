import { logEvent } from '@/lib/observability'

import { buildDeviceAccessAuditEntry, recordDeviceAccessChange } from './access-audit'
import { teamGrant } from './device-grant-access'
import { agentDevices } from './store'

import type { DeviceAccessAuditEntry, DeviceAccessChanger } from './access-audit'
import type { AgentDevice, DeviceGrant } from './store'
import type { Document, Filter, UpdateFilter } from 'mongodb'

/** Someone who left the team keeps no use or management of any computer in it. */
export async function dropFromTeamGrants(
  teamId: string,
  userId: string,
  by: DeviceAccessChanger,
): Promise<void> {
  const without = (ids: string[]) => ids.filter((id) => id !== userId)

  await auditEach(
    teamId,
    by,
    { access: { $elemMatch: { teamId, $or: [{ userIds: userId }, { managerIds: userId }] } } },
    {
      $set: { sharedHome: true },
      $pull: { 'access.$[grant].userIds': userId, 'access.$[grant].managerIds': userId },
    },
    (grant) => ({
      everyone: grant.everyone,
      userIds: without(grant.userIds),
      managerIds: without(grant.managerIds),
    }),
    [{ 'grant.teamId': teamId }],
  )
}

/** An owner who left the team: their own computers stop being granted in it. */
export async function dropOwnerTeamGrants(
  teamId: string,
  ownerId: string,
  by: DeviceAccessChanger,
): Promise<void> {
  await auditEach(
    teamId,
    by,
    { userId: ownerId, box: { $exists: false }, 'access.teamId': teamId },
    { $set: { sharedHome: true }, $pull: { access: { teamId } } },
    () => null,
  )
}

/**
 * Updates every computer the filter matches, one at a time so each audit names the grant it
 * replaced. The update must stop the computer matching; one that comes back anyway ends the loop.
 */
async function auditEach(
  teamId: string,
  by: DeviceAccessChanger,
  filter: Filter<AgentDevice>,
  update: UpdateFilter<AgentDevice>,
  next: (grant: DeviceGrant) => Omit<DeviceGrant, 'teamId'> | null,
  arrayFilters?: Document[],
  owner?: DeviceAccessAuditEntry['owner'],
): Promise<void> {
  const seen = new Set<string>()

  for (;;) {
    const before = await agentDevices().findOneAndUpdate(filter, update, {
      returnDocument: 'before',
      ...(arrayFilters ? { arrayFilters } : {}),
    })

    if (!before) return
    if (seen.has(String(before._id))) {
      logEvent('warn', 'agent.device_grants.audit_loop_repeat', { deviceId: before.deviceId })

      return
    }
    seen.add(String(before._id))
    const grant = teamGrant(before, teamId)

    await recordDeviceAccessChange({
      ...buildDeviceAccessAuditEntry(before, teamId, grant ? next(grant) : null, by),
      ...(owner ? { owner } : {}),
    })
  }
}

/**
 * The team's cloud computers someone owned pass to the team's owner when they leave, each
 * audited with who held it before. Who may use or manage it does not change.
 */
export async function transferTeamComputers(
  teamId: string,
  fromId: string,
  toId: string,
  by: DeviceAccessChanger,
): Promise<void> {
  await auditEach(
    teamId,
    by,
    // A member's cloud computer holds their own sign-ins, so it never passes to anyone.
    {
      'box.teamId': teamId,
      'box.createdBy': fromId,
      'box.managed': { $exists: false },
      'box.provider': { $nin: ['k8s', 'docker'] },
    },
    { $set: { 'box.createdBy': toId, updatedAt: new Date() } },
    ({ everyone, userIds, managerIds }) => ({ everyone, userIds, managerIds }),
    undefined,
    { from: fromId, to: toId },
  )
}
