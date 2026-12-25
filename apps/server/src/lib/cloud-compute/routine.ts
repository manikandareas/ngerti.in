import { config } from '@/config'
import { boundProviderConnectionId } from '@/lib/agent/db/credential-source'
import { buildPendingUserMessage } from '@/lib/agent/pending-message-store'
import { routinePlacement } from '@/lib/agent/routine-placement'
import { digest } from '@/lib/billing/mutation'
import { guardCloudRoutine } from '@/lib/cloud-admin/routine'
import { routineReason } from '@/lib/cloud-admin/routine-block'
import { stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { isManagedConnection } from '@/lib/managed-ai/catalog'
import { binding, checkRoutine } from '@/lib/metering/binding'

import { acceptStart, authoredKey } from './admission'
import { operations, waiting } from './store'

import type { ConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

type Occurrence = {
  trigger: AgentTrigger
  target: AgentConversation
  fire: ConversationTriggerRun
  messageId: string
  renderedText: string
  metadata: MessageMetadata
  heartbeatStream?: string
}

function owner({ trigger, target, heartbeatStream }: Occurrence) {
  const { teamId, userId } = target

  if (
    !teamId ||
    trigger.teamId !== teamId ||
    trigger.userId !== userId ||
    !trigger._id ||
    !target.runtimeId
  )
    throw stale()
  if (
    (trigger.proactive && !heartbeatStream) ||
    trigger.projectBinding ||
    trigger.groupRoutineExecutor
  )
    throw stale()

  return { teamId, userId }
}

export async function queueManagedRoutine(input: Occurrence) {
  if (!config.cloud.provisioning && !config.cloud.computer) return
  const { trigger, target, fire, messageId, metadata, renderedText, heartbeatStream } = input
  const connectionId = await boundProviderConnectionId(target)

  if (!connectionId || !isManagedConnection(connectionId)) return
  const member = owner(input)
  const { sessionId } = target
  const revision = trigger.configRevision ?? 0
  const key = authoredKey(sessionId, digest(fire.id, revision, messageId))
  const placementRevision = await routinePlacement(target)

  try {
    return await acceptStart(
      member,
      key,
      { source: 'routine', connectionId },
      [fire.id, revision, messageId],
      async ({ tx, machine, operation }) => {
        // The scheduler already owns this session. Never occupy a paid queue
        // slot while an older send needs the same session to make progress.
        if (
          heartbeatStream &&
          (await operations().findOne(
            {
              ...member,
              targetId: sessionId,
              state: { $in: waiting },
            },
            { session: tx.session, projection: { _id: 1 } },
          ))
        )
          throw new AppError(409, 'runtime_offline', 'A prior message is waiting.')
        const current = await checkRoutine(tx, machine, sessionId, fire.id, heartbeatStream)

        if (current.revision !== revision) throw stale()
        operation.trigger = current
        operation.targetId = sessionId
        operation.messageId = messageId
        if (heartbeatStream) operation.streamId = heartbeatStream
        operation.bindingRevision = digest(await binding(tx, machine, sessionId))

        return {
          message: {
            ...buildPendingUserMessage({
              source: 'agent.resource',
              actorUserId: member.userId,
              renderedText,
              metadata,
            }),
            id: messageId,
            trigger: fire,
            placementRevision,
          },
        }
      },
    )
  } catch (error) {
    if (error instanceof AppError && error.code !== 'runtime_offline')
      await guardCloudRoutine(trigger, target, routineReason(error.code))
    throw error
  }
}

// Heartbeats have their own settlement callbacks and privacy checks. Store
// neither their context nor any signal text in the ordinary work queue.
export async function awaitRoutineComputer(input: Occurrence, stopped: () => boolean) {
  if (!input.heartbeatStream) throw stale()
  const receipt = await queueManagedRoutine(input)

  if (!receipt) return
  const scope = {
    _id: receipt.id,
    streamId: input.heartbeatStream,
    targetId: input.target.sessionId,
  }

  while (!stopped()) {
    const op = await operations().findOne(scope)

    if (!op || !waiting.includes(op.state) || op.deadline.getTime() <= Date.now()) break
    if (op.state === 'queued' && op.dispatching) return
    await Bun.sleep(500)
  }
  throw new AppError(409, 'routine_changed', 'The private Computer is unavailable for this check.')
}
