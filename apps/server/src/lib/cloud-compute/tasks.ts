import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { managedCatalog, managedPiModel, managedRuntime } from '@/lib/managed-ai/catalog'
import { binding } from '@/lib/metering/binding'

import { acceptStart, authoredKey } from './admission'
import { operations, parked } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Member, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

type Input = Member & {
  sessionId: string
  connectionId: string
  runtimeId?: string
  revision?: number
  version?: string
  message: PendingUserMessage
  model?: string
  locale: string
}

function requireMessage(input: Input) {
  const { message, userId } = input
  const chat = message.chat

  if (
    !chat ||
    message.source !== 'app' ||
    message.id !== chat.message.id ||
    chat.message.role !== 'user' ||
    message.actorUserId !== userId ||
    !chat.streamId ||
    !/^[\w-]{1,128}$/u.test(message.id) ||
    JSON.stringify(message).length > 12_000_000
  )
    throw stale()

  return chat
}

// A canceled first draft may have created an empty Task before any disk existed.
// An old runtime with a real disk or messages must never be silently replaced.
async function moveEmptyTask(
  tx: Transaction,
  seat: Seat,
  previous: AgentConversation,
  runtime: string,
  input: Input,
) {
  const { sessionId, connectionId } = input
  const { userId, teamId, joinedAt } = seat
  const old = previous.runtimeId && parseLocalRuntimeId(previous.runtimeId)

  if (
    !old ||
    old.userId !== userId ||
    old.provider !== 'pi' ||
    old.instanceId ||
    previous.messageCount !== 0 ||
    previous.providerConnectionId !== connectionId
  )
    throw unavailable()
  const opts = { session: tx.session }
  const retired = await cloudStore().allocations.findOne(
    {
      userId,
      teamId,
      joinedAt,
      deviceId: old.deviceId,
      state: 'deleted',
      live: false,
      machineId: { $exists: false },
    },
    opts,
  )

  if (
    !retired ||
    !(await operations().findOne(
      {
        userId,
        teamId,
        joinedAt,
        allocationId: retired._id,
        targetId: sessionId,
        connectionId,
        source: 'task',
        runId: { $exists: false },
      },
      opts,
    )) ||
    (await agentMessages().findOne({ sessionId }, opts))
  )
    throw unavailable()
  const moved = await updateConversationSettings(
    {
      sessionId,
      userId,
      teamId,
      runtimeId: previous.runtimeId,
      messageCount: 0,
      providerConnectionId: connectionId,
    },
    { $set: { runtimeId: runtime } },
    { actorId: userId, via: 'placement' },
    tx.session,
  )

  if (!moved.matchedCount) throw stale()
}

async function checkTask(
  tx: Transaction,
  machine: Seat,
  previous: AgentConversation,
  runtime: string,
  input: Input,
) {
  const { userId, teamId, runtimeId } = input

  if (
    previous.userId !== userId ||
    previous.teamId !== teamId ||
    previous.kind === 'channel' ||
    previous.workspace?.projectId ||
    previous.external
  )
    throw unavailable()
  if (runtimeId && runtimeId !== runtime && runtimeId !== previous.runtimeId) throw stale()
  if (previous.runtimeId !== runtime) await moveEmptyTask(tx, machine, previous, runtime, input)
}

export async function queueManagedTask(input: Input) {
  const { teamId, userId, connectionId, sessionId, message, model, version, revision, runtimeId } =
    input
  const chat = requireMessage(input)
  const member = { teamId, userId }
  const key = authoredKey(sessionId, message.id)
  const fingerprint = [
    connectionId,
    sessionId,
    model,
    version,
    revision,
    runtimeId,
    chat.message.parts,
    chat.decisionReplyTo,
    chat.credentialAccess,
  ]
  const result = await acceptStart(
    member,
    key,
    { source: 'task', connectionId, version, revision },
    fingerprint,
    async ({ tx, machine, operation }) => {
      const { session, now } = tx
      const runtime = managedRuntime(machine)
      const catalog = managedCatalog(machine)

      if (!catalog || (model && model !== catalog.model)) throw stale()
      const previous = await agentConversations().findOne({ sessionId }, { session })

      if (previous) {
        await checkTask(tx, machine, previous, runtime, input)
      } else {
        if (
          (runtimeId && runtimeId !== runtime) ||
          version !== catalog.version ||
          revision !== machine.revision
        )
          throw stale()
        const firstMessage = message.renderedText.slice(0, 500)

        await agentConversations().insertOne(
          {
            sessionId,
            ...member,
            title: firstMessage.slice(0, 80) || 'New task',
            firstMessage,
            messageCount: 0,
            createdAt: now,
            lastActiveAt: now,
            metadata: { locale: input.locale, source: 'app' },
            generalAccess: 'none',
            agentRuntime: 'pi',
            runtimeId: runtime,
            runtimeLabel: 'Private Computer',
            initialSessionConfig: { model: managedPiModel(catalog.model) },
            providerConnectionId: connectionId,
          },
          { session },
        )
      }
      if (
        await agentMessages().findOne(
          { sessionId, userId, messageId: message.id },
          { session, projection: { _id: 1 } },
        )
      )
        throw stale()
      operation.bindingRevision = digest(await binding(tx, machine, sessionId))
      if (
        chat.decisionReplyTo &&
        (await parked().findOne(
          { ...member, targetId: sessionId, 'message.chat.decisionReplyTo': chat.decisionReplyTo },
          { session },
        ))
      )
        throw new AppError(409, 'decision_already_answered', 'This question was already answered')
      operation.targetId = sessionId
      operation.messageId = message.id
      operation.streamId = chat.streamId

      return { message }
    },
  )
  const row = await operations().findOne(
    { ...member, _id: result.id },
    { projection: { streamId: 1 } },
  )

  if (!row?.streamId) throw stale()

  return { ...result, streamId: row.streamId }
}
