import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { isPrivateDestination, liveChief } from '@/lib/agent/chief-store'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { verifyConnection } from '@/lib/entitlements/model'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { AI_CONSENT_VERSION } from '@/lib/identity/ai-consent'
import { managedCatalog, managedRuntime } from '@/lib/managed-ai/catalog'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Allocation, Member, Run } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export async function checkRoutine(
  tx: Transaction,
  member: Member,
  sessionId: string,
  id: string,
  streamId?: string,
) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw stale()
  const trigger = await agentTriggers().findOne(
    {
      _id: new ObjectId(id),
      teamId: member.teamId,
      userId: member.userId,
      targetSessionId: sessionId,
      enabled: true,
      $or: [
        { triggerType: { $nin: ['heartbeat', 'loop'] }, proactive: { $exists: false } },
        ...(streamId
          ? [
              {
                triggerType: { $in: ['heartbeat', 'loop'] as ('heartbeat' | 'loop')[] },
                'heartbeatRun.streamId': streamId,
              },
            ]
          : []),
      ],
      groupRoutineExecutor: { $exists: false },
    },
    { session: tx.session, projection: { configRevision: 1, placementRevision: 1, proactive: 1 } },
  )

  if (!trigger) throw stale()
  if (
    trigger.proactive &&
    (!trigger.placementRevision || trigger.proactive.cloudApproval !== trigger.placementRevision)
  )
    throw stale()

  return { id, revision: trigger.configRevision ?? 0 }
}

type Offer = ReturnType<typeof managedCatalog>
type PrivateChat = {
  sessionId: string
  chat: AgentConversation
  parent: AgentConversation | null
}

async function lockConversations(
  tx: Transaction,
  machine: Allocation,
  sessionId: string,
  offer: Offer,
): Promise<PrivateChat> {
  const { teamId, userId } = machine
  const runtimeId = offer ? managedRuntime(machine) : machine.deviceId
  const lockChat = (id: string) =>
    agentConversations().findOneAndUpdate(
      {
        sessionId: id,
        teamId,
        userId,
        runtimeId,
        archivedAt: { $exists: false },
        kind: { $ne: 'channel' },
        generalAccess: 'none',
        'participantIds.0': { $exists: false },
        ...(!offer ? { 'claudeCodePreviewContext.activeChannelId': { $exists: false } } : {}),
        'claudeCodePreviewContext.sharedChannel': { $ne: true },
        runtimeMigration: { $exists: false },
        runtimeOperation: { $exists: false },
        ...(!offer ? { parentSessionId: { $exists: false } } : {}),
      },
      { $set: { cloudFence: randomUUID() } },
      {
        session: tx.session,
        projection: {
          providerConnectionId: 1,
          settingsRevision: 1,
          runtimeReportCount: 1,
          chiefRevision: 1,
          parentSessionId: 1,
          isChiefOfStaff: 1,
          chiefPrivate: 1,
          'claudeCodePreviewContext.activeChannelId': 1,
        },
      },
    )

  const chat = await lockChat(sessionId)

  if (!chat) throw unavailable()
  const parent = chat.parentSessionId ? await lockChat(chat.parentSessionId) : null

  if (chat.parentSessionId && (!parent || parent.parentSessionId)) throw unavailable()

  return { sessionId, chat, parent }
}

async function requireCurrentChief(
  tx: Transaction,
  member: Member,
  { sessionId, chat, parent }: PrivateChat,
  channelId?: string,
) {
  const { teamId, userId } = member
  const scope = { teamId, ownerId: userId }
  const chief = chat.isChiefOfStaff ? chat : parent

  if (chief?.isChiefOfStaff) {
    const current = await liveChief(scope, tx.session)

    if (
      !current ||
      current.bot.sessionId !== (chief === chat ? sessionId : chat.parentSessionId) ||
      current.owner.chiefRevision !== chief.chiefRevision ||
      (channelId && current.dm.sessionId !== channelId)
    )
      throw stale()
  }
}

async function requirePrivateChannel(
  tx: Transaction,
  { teamId, userId }: Member,
  { sessionId, chat }: PrivateChat,
  channelId?: string,
) {
  const scope = { teamId, ownerId: userId }
  const active = chat.claudeCodePreviewContext?.activeChannelId

  if (channelId && active && active !== channelId) throw stale()
  if (channelId || active) {
    const channel = await agentConversations().findOne(
      { sessionId: channelId ?? active, teamId, userId },
      { session: tx.session },
    )

    if (!isPrivateDestination(channel, scope, sessionId)) throw unavailable()
  }
}

function selection({ chat, parent }: PrivateChat) {
  if (
    parent &&
    chat.providerConnectionId &&
    chat.providerConnectionId !== parent.providerConnectionId
  )
    throw stale()
  const connection = parent ? parent.providerConnectionId : chat.providerConnectionId

  if (!connection) throw unavailable()
  const revision = chat.settingsRevision ?? 0
  const chief = chat.chiefRevision === undefined ? {} : { chiefRevision: chat.chiefRevision }

  return { connection, revision, ...chief }
}

function managedRevision(chat: AgentConversation) {
  return (chat.settingsRevision ?? 0) - (chat.runtimeReportCount ?? 0)
}

function cloudBinding(
  bound: PrivateChat,
  offer: Offer,
  { connection, revision, ...chief }: ReturnType<typeof selection>,
): Run['binding'] {
  const { parent, chat } = bound

  if (offer && config.cloud.aiProvider) {
    if (connection !== offer.connectionId) throw stale()

    return {
      connection,
      revision: managedRevision(chat),
      ...chief,
      ...(parent && chat.parentSessionId
        ? {
            parent: {
              sessionId: chat.parentSessionId,
              revision: managedRevision(parent),
              ...(parent.chiefRevision === undefined
                ? {}
                : { chiefRevision: parent.chiefRevision }),
            },
          }
        : {}),
      credentialVersion: config.cloud.aiProvider.credentialVersion,
      payer: 'cloud',
      model: offer.model,
      processor: offer.processor,
      consentVersion: offer.version,
    }
  }
  if (!config.cloud.fixtures || connection !== 'cloud-fixture:flash-v1') throw stale()

  return {
    connection,
    revision,
    ...chief,
    credentialVersion: 1,
    payer: 'cloud',
    model: 'flash-v1',
    consentVersion: AI_CONSENT_VERSION,
  }
}

// Re-read both ends of a private Task's inheritance chain inside each admission.
// A move, share, payer change or concurrent settings edit invalidates the lease.
export async function binding(
  tx: Transaction,
  machine: Allocation,
  sessionId: string,
  channelId?: string,
): Promise<Run['binding']> {
  if (machine.modelPayer === 'none') throw stale()
  const offer = machine.modelPayer === 'cloud' ? managedCatalog(machine) : undefined
  const bound = await lockConversations(tx, machine, sessionId, offer)

  if (offer) {
    await requireCurrentChief(tx, machine, bound, channelId)
    await requirePrivateChannel(tx, machine, bound, channelId)
  }
  const selected = selection(bound)

  if (machine.modelPayer === 'cloud') return cloudBinding(bound, offer, selected)
  const { connection, revision, ...chief } = selected

  if (machine.connection?.id !== connection) throw stale()
  await verifyConnection(tx, machine)

  return {
    connection,
    revision,
    ...chief,
    credentialVersion: machine.connection.version,
    payer: 'customer',
    model: machine.connection.model,
  }
}
