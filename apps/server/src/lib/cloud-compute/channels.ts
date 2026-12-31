import { config } from '@/config'
import { channelNotice, channelNoticeSender } from '@/lib/agent/channel-wake'
import { isPrivateDestination, liveChief } from '@/lib/agent/chief-store'
import { chatName } from '@/lib/agent/db/channels'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { buildPendingUserMessage } from '@/lib/agent/pending-message-store'
import { digest } from '@/lib/billing/mutation'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { isCloud } from '@/lib/instance/cloud'
import { isManagedConnection } from '@/lib/managed-ai/catalog'
import { binding } from '@/lib/metering/binding'

import { acceptStart, authoredKey } from './admission'

import type { ChannelPost, Operation } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Member } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

function checkDeferred(
  bot: AgentConversation,
  selected: NonNullable<AgentConversation['managedOffer']>,
  op: Operation,
) {
  if (
    bot.runtimeId ||
    bot.providerConnectionId ||
    (bot.isChiefOfStaff && bot.botOnboarding !== 'pending') ||
    selected.selectionId !== op.selectionId ||
    selected.connectionId !== op.connectionId ||
    selected.version !== op.version ||
    selected.revision !== op.revision
  )
    throw stale()
}

async function pendingTarget(tx: Transaction, op: Operation) {
  const { teamId, userId, targetId, channelId } = op
  if (!targetId || !channelId) throw stale()
  const scope = { teamId, ownerId: userId }
  if (op.chiefRevision !== undefined) {
    const current = await liveChief(scope, tx.session)
    if (
      !current ||
      current.bot.sessionId !== targetId ||
      current.dm.sessionId !== channelId ||
      current.owner.chiefRevision !== op.chiefRevision
    )
      throw stale()
    return current.bot
  }

  const find = (sessionId: string) =>
    agentConversations().findOne(
      { teamId, userId, sessionId, archivedAt: { $exists: false } },
      { session: tx.session },
    )
  const bot = await find(targetId)
  if (
    !bot?.avatar ||
    bot.isChiefOfStaff ||
    bot.chiefPrivate ||
    bot.parentSessionId ||
    bot.generalAccess !== 'none' ||
    bot.participantIds?.length ||
    !isPrivateDestination(await find(channelId), scope, targetId)
  )
    throw stale()
  return bot
}

export async function pendingBot(tx: Transaction, op: Operation) {
  const bot = await pendingTarget(tx, op)
  if (bot.managedOffer) {
    checkDeferred(bot, bot.managedOffer, op)
    return true
  }
  if (
    bot.managedFirstPost?.selectionId !== op.selectionId ||
    bot.providerConnectionId !== op.connectionId
  )
    throw stale()
  return false
}

function isManagedBot(connectionId?: string) {
  return connectionId && isManagedConnection(connectionId)
}

type Send = Member & {
  channel: AgentConversation
  post: ChannelPost
  selectionId?: string
  signedIn: boolean
  fingerprint: unknown
}

function acceptsQueue() {
  return isCloud() && (config.cloud.provisioning || Boolean(config.cloud.computer))
}

export async function queueManagedChannel(input: Send) {
  if (!acceptsQueue()) return
  const { teamId, userId, channel, post, signedIn } = input
  const targetId = channel.agentSessionIds?.[0]

  if (!targetId || channel.group || channel.external) return
  const owner = { teamId, ownerId: userId }
  const bot = await agentConversations().findOne(
    { teamId, sessionId: targetId },
    {
      projection: { providerConnectionId: 1, managedOffer: 1, chiefRevision: 1, isChiefOfStaff: 1 },
    },
  )

  const selectionId =
    input.selectionId ?? (!bot?.isChiefOfStaff ? bot?.managedOffer?.selectionId : undefined)
  if (!selectionId && !isManagedBot(bot?.providerConnectionId)) return
  if (!signedIn || !bot || !isPrivateDestination(channel, owner, targetId)) throw unavailable()
  const key = authoredKey(channel.sessionId, post.id)
  const intent = {
    source: 'chat' as const,
    connectionId: bot.managedOffer?.connectionId ?? bot.providerConnectionId,
  }

  let ready: Operation | undefined
  const receipt = await acceptStart(
    { teamId, userId },
    key,
    intent,
    [input.selectionId, input.fingerprint],
    async ({ tx, machine, operation }) => {
      const { session } = tx

      // A ready computer needs no setup transition in the next queue pass.
      if (machine.state === 'ready') {
        operation.state = 'queued'
        ready = operation
      }
      operation.channelId = channel.sessionId
      operation.targetId = targetId
      operation.messageId = post.id
      if (selectionId) {
        operation.selectionId = selectionId
        if (bot.isChiefOfStaff) {
          if (bot.chiefRevision === undefined) throw stale()
          operation.chiefRevision = bot.chiefRevision
        }
        await pendingBot(tx, operation)
      } else {
        operation.bindingRevision = digest(await binding(tx, machine, targetId, channel.sessionId))
      }
      if (
        await agentMessages().findOne(
          { sessionId: channel.sessionId, userId, messageId: post.id },
          { session, projection: { _id: 1 } },
        )
      )
        throw stale()
      const message = buildPendingUserMessage({
        source: 'agent.resource',
        actorUserId: userId,
        renderedText: channelNotice(channel.sessionId),
        metadata: channelNoticeSender(
          teamId,
          channel.sessionId,
          chatName(channel) || 'Private chat',
        ),
      })

      return { message: { ...message, id: operation._id }, post }
    },
  )

  // A transaction retry can resolve to a previous receipt instead of our own write.
  return { id: receipt.id, ready: ready?._id === receipt.id ? ready : undefined }
}
