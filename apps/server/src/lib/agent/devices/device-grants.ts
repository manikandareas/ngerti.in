import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { buildDeviceAccessAuditEntry, recordDeviceAccessChange } from './access-audit'
import { migrateDeviceAccessGrants } from './device-grants-migration'
import { agentDevices } from './store'
import type { DeviceAccessChanger } from './access-audit'
import type { AgentDevice } from './store'
import type { ClientSession } from 'mongodb'

import { teamGrant, teamUse } from './device-grant-access'

/**
 * Who besides a computer's owner may use or manage it, one grant per team.
 * A cloud computer counts only in its own team; a person's computer in every
 * team its owner grants in. See box-access for what each level allows.
 */

/** Indexes grants, then moves access stored the old way into them, before any request reads it. */
export async function setupDeviceGrantIndexes(): Promise<void> {
  await agentDevices().createIndex(
    { 'access.teamId': 1 },
    { partialFilterExpression: { 'access.0': { $exists: true } }, name: 'agent_device_access' },
  )
  const migrated = await migrateDeviceAccessGrants()

  if (migrated > 0)
    logEvent('info', 'backend.migration.device_access_grants', { devices: migrated })
}

/**
 * Replaces who may use the computer in this team, and its managers when given; otherwise it
 * keeps them. One update, so two saves at once never leave the team with two grants or none.
 * Every change is audited with who made it and the grant it replaced.
 */
export async function setTeamUse(
  userId: string,
  deviceId: string,
  teamId: string,
  use: { everyone: boolean; userIds: string[] },
  by: DeviceAccessChanger,
  /** The new managers, and when they follow from the ones read, those, which must still hold. */
  managers?: { ids: string[]; read?: string[] },
  addition?: { snapshot: AgentDevice; session?: ClientSession },
): Promise<boolean> {
  const { ids: managerIds, read: readManagers } = managers ?? {}
  // A grant gives access to the entire home, including logins established in other teams.
  const device = addition?.snapshot ?? (await agentDevices().findOne({ userId, deviceId }))

  if (!device) return false
  const owner = device.box?.createdBy ?? device.userId
  const wasShared =
    device.sharedHome ||
    device.access?.some(
      (grant) =>
        grant.everyone || [...grant.userIds, ...grant.managerIds].some((id) => id !== owner),
    )
  const sharing = use.everyone || [...use.userIds, ...(managerIds ?? [])].some((id) => id !== owner)

  if (
    sharing &&
    !wasShared &&
    (device.lastSeenAt || device.credentialIssuedAt || device.box?.selfServe)
  )
    throw new AppError(
      409,
      'private_computer',
      'This computer has a private home. Create a shared computer for teammates.',
    )
  const others = {
    $filter: { input: { $ifNull: ['$access', []] }, cond: { $ne: ['$$this.teamId', teamId] } },
  }
  const current = {
    $arrayElemAt: [
      {
        $filter: { input: { $ifNull: ['$access', []] }, cond: { $eq: ['$$this.teamId', teamId] } },
      },
      0,
    ],
  }
  const filter = {
    userId,
    deviceId,
    ...(device.updatedAt ? { updatedAt: device.updatedAt } : {}),
    ...(readManagers ? sameManagers(teamId, readManagers) : {}),
    ...(addition ? sameGrant(addition.snapshot, teamId) : {}),
  }
  const before = await agentDevices().findOneAndUpdate(
    filter,
    [
      {
        $set: {
          access: {
            $concatArrays: [
              others,
              [
                {
                  teamId: { $literal: teamId },
                  everyone: { $literal: use.everyone },
                  userIds: { $literal: use.userIds },
                  managerIds: managerIds
                    ? { $literal: managerIds }
                    : {
                        $let: { vars: { current }, in: { $ifNull: ['$$current.managerIds', []] } },
                      },
                },
              ],
            ],
          },
          ...legacyUse(teamId, use),
          ...(wasShared || sharing ? { sharedHome: true } : {}),
          updatedAt: '$$NOW',
        },
      },
    ],
    {
      returnDocument: 'before',
      ...(addition?.session ? { session: addition.session } : {}),
    },
  )

  // Someone changed the managers since the read: writing would put the old ones back.
  if (!before && readManagers && (await agentDevices().findOne({ userId, deviceId })))
    throw new AppError(
      409,
      'access_changed',
      'Access changed while you were editing; reopen Manage access.',
    )
  if (!before) return false
  const kept = teamGrant(before, teamId)?.managerIds ?? []

  await recordDeviceAccessChange(
    buildDeviceAccessAuditEntry(before, teamId, { ...use, managerIds: managerIds ?? kept }, by),
    addition?.session,
  )

  return true
}

function sameGrant(device: AgentDevice, teamId: string) {
  const grant = teamGrant(device, teamId)

  return {
    'box.createdBy': device.box?.createdBy ?? { $exists: false },
    'box.teamId': device.box?.teamId ?? { $exists: false },
    access: grant
      ? {
          $elemMatch: {
            teamId,
            everyone: grant.everyone,
            userIds: grant.userIds,
            managerIds: grant.managerIds,
          },
        }
      : { $not: { $elemMatch: { teamId } } },
  }
}

/** Matches only while this team's managers are still exactly these; none also means no grant yet. */
function sameManagers(teamId: string, managerIds: string[]) {
  const same = { access: { $elemMatch: { teamId, managerIds } } }

  return managerIds.length
    ? same
    : { $or: [same, { access: { $not: { $elemMatch: { teamId } } } }] }
}

/**
 * The same list in the fields an older release reads, so a rollback still sees it:
 * a cloud computer's own list, which named its creator, or a person's computer's share.
 */
function legacyUse(teamId: string, use: { everyone: boolean; userIds: string[] }) {
  const isBox = { $eq: [{ $type: '$box' }, 'object'] }
  const owner = { $ifNull: ['$box.createdBy', '$userId'] }
  const otherShares = {
    $filter: { input: { $ifNull: ['$shares', []] }, cond: { $ne: ['$$this.teamId', teamId] } },
  }
  const share = { teamId, level: 'full', ...use }

  return {
    box: {
      $cond: [
        isBox,
        {
          $mergeObjects: [
            '$box',
            {
              access: {
                everyone: { $literal: use.everyone },
                userIds: { $concatArrays: [[owner], { $literal: use.userIds }] },
              },
            },
          ],
        },
        '$$REMOVE',
      ],
    },
    shares: {
      $cond: [
        isBox,
        '$shares',
        {
          $concatArrays: [
            otherShares,
            use.everyone || use.userIds.length > 0 ? [{ $literal: share }] : [],
          ],
        },
      ],
    },
  }
}

/** Lets these people use the computer in this team too, keeping everyone it already lets. */
export async function addTeamUse(
  device: AgentDevice,
  teamId: string,
  userIds: string[],
  by: DeviceAccessChanger,
  session?: ClientSession,
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await agentDevices().findOne(
      { userId: device.userId, deviceId: device.deviceId },
      session ? { session } : undefined,
    )

    if (!current) return false
    const grant = teamGrant(current, teamId)
    const owner = current.box?.createdBy ?? current.userId

    if (
      (current.box && current.box.teamId !== teamId) ||
      (owner !== by.actorUserId && !grant?.managerIds.includes(by.actorUserId))
    )
      throw new AppError(
        403,
        'computer_manage_required',
        'Only the owner or a manager of that computer can give teammates use of it.',
      )
    const use = teamUse(current, teamId)

    if (use.everyone || userIds.every((id) => use.userIds.includes(id))) return true
    if (
      await setTeamUse(
        current.userId,
        current.deviceId,
        teamId,
        { everyone: false, userIds: [...new Set([...use.userIds, ...userIds])] },
        by,
        undefined,
        { snapshot: current, session },
      )
    )
      return true
  }
  throw new AppError(
    409,
    'access_changed',
    'Computer access changed while you were editing. Try again.',
  )
}

export { teamGrant, teamUse } from './device-grant-access'
export {
  dropFromTeamGrants,
  dropOwnerTeamGrants,
  transferTeamComputers,
} from './device-grant-removal'
