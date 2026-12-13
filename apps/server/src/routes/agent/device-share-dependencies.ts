import { agentConversations } from '@/lib/agent/db/shared'
import { deviceAccessDeps, revokeBoxStreams } from '@/lib/agent/devices/box-access'
import { setTeamUse } from '@/lib/agent/devices/device-grants'
import {
  decideShareApproval,
  dropShareApprovals,
  findOwnShareApproval,
  listPendingShareApprovals,
  listPendingShareApprovalsFrom,
} from '@/lib/agent/devices/local-share-store'
import {
  dropShareTrusts,
  listShareTrusts,
  trustTeammate,
} from '@/lib/agent/devices/local-share-trust'
import { getAgentDevice, isActiveTeamMember } from '@/lib/agent/devices/store'
import { getTeamMembers } from '@/lib/identity'
import { settleShareApprovalQueue } from './session-queue-share-approval'
import type { DeviceAccessDeps } from '@/lib/agent/devices/box-access'
import type { ShareApproval } from '@/lib/agent/devices/local-share-store'
import type { AgentDevice } from '@/lib/agent/devices/store'

export type DeviceShareRouteDependencies = {
  access: DeviceAccessDeps
  isMember: (userId: string, teamId: string) => Promise<boolean>
  teamMembers: (teamId: string) => Promise<{ id: string }[]>
  getDevice: (ownerId: string, deviceId: string) => Promise<AgentDevice | null>
  setUse: typeof setTeamUse
  revokeStreams: (devices: AgentDevice[], actorIds: string[], teamId: string) => Promise<void>
  dropApprovals: typeof dropShareApprovals
  pendingApprovals: (ownerId: string, teamId: string) => Promise<ShareApproval[]>
  pendingFrom: typeof listPendingShareApprovalsFrom
  decide: typeof decideShareApproval
  ownApproval: typeof findOwnShareApproval
  settleQueue: (approval: ShareApproval) => Promise<void>
  trust: typeof trustTeammate
  listTrusts: typeof listShareTrusts
  dropTrusts: typeof dropShareTrusts
  conversationTitles: (sessionIds: string[]) => Promise<Map<string, string>>
}

/** The titles of the conversations waiting, so the owner sees what they approve. */
async function getConversationTitles(sessionIds: string[]): Promise<Map<string, string>> {
  if (!sessionIds.length) return new Map()
  const rows = await agentConversations()
    .find(
      { sessionId: { $in: [...new Set(sessionIds)] } },
      { projection: { sessionId: 1, title: 1 } },
    )
    .toArray()

  return new Map(rows.flatMap((row) => (row.title ? [[row.sessionId, row.title] as const] : [])))
}

export const defaultDependencies: DeviceShareRouteDependencies = {
  access: deviceAccessDeps,
  isMember: isActiveTeamMember,
  teamMembers: (teamId) => getTeamMembers(teamId),
  getDevice: getAgentDevice,
  setUse: setTeamUse,
  revokeStreams: revokeBoxStreams,
  dropApprovals: dropShareApprovals,
  pendingApprovals: listPendingShareApprovals,
  pendingFrom: listPendingShareApprovalsFrom,
  decide: decideShareApproval,
  ownApproval: findOwnShareApproval,
  settleQueue: settleShareApprovalQueue,
  trust: trustTeammate,
  listTrusts: listShareTrusts,
  dropTrusts: dropShareTrusts,
  conversationTitles: getConversationTitles,
}
