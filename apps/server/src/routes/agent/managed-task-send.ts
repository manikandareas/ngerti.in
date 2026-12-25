// A message to a Task on Ngertiin AI waits durably while its private Computer starts.
import { config } from '@/config'
import { providerAccessRevoked } from '@/lib/agent/providers'
import { stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { isManagedConnection, managedPiModel } from '@/lib/managed-ai/catalog'
import { offerSelection } from '@/lib/managed-ai/first-chat'
import { logEvent } from '@/lib/observability'

import { assertDecisionUnanswered } from './decision-reply'
import { assertQueueable, freshSend, queuedChatItem } from './queueable-chat'
import { queuedChatReply } from './session-queue-turn'

import type { QueueableChat } from './queueable-chat'
import type { AgentChatBody } from './types'

type Send = Omit<QueueableChat, 'snapshot' | 'runtimeOffline'> & {
  sessionId: string
  teamId?: string
}

type Selection = {
  /** The conversation's own or inherited account, else the one picked for a new Task. */
  boundProviderConnectionId?: string
  newWorkspace?: unknown
  launch?: unknown
}

/** Project work (its checkout and launch receipt) and the Chief keep their own paths. */
function waitsForComputer({ newWorkspace, launch }: Selection, send: Send) {
  const { body, conversation } = send

  return (
    (config.cloud.provisioning || Boolean(config.cloud.computer)) &&
    !launch &&
    !newWorkspace &&
    !body.workspace &&
    !conversation?.workspace?.projectId &&
    !conversation?.chiefPrivate &&
    !conversation?.isChiefOfStaff &&
    body.resumeQueueRevision === undefined &&
    freshSend(send)
  )
}

/** The reviewed offer, required for a new Task and always for the account in use. */
function reviewedOffer({ managedOffer }: AgentChatBody, connectionId: string, isNew: boolean) {
  if (managedOffer === undefined) {
    if (isNew) throw stale()

    return
  }
  const offer = offerSelection.safeParse(managedOffer)

  if (!offer.success) throw new AppError(400, 'invalid_request', 'Invalid managedOffer')
  if (offer.data.connectionId !== connectionId) throw stale()

  return offer.data
}

/** Work that keeps its own path still runs only on the reviewed account and a named runtime. */
function refuseStrayOffer({ body, conversation }: Send, connectionId: string | undefined) {
  const runtimeId = body.runtimeId ?? conversation?.runtimeId

  if (body.managedOffer !== undefined && !(connectionId && runtimeId)) throw stale()
  if (connectionId) reviewedOffer(body, connectionId, false)
}

function requestedModel({ agentRuntime, initialSessionConfig }: AgentChatBody) {
  const model = initialSessionConfig?.model

  if (agentRuntime && agentRuntime !== 'pi')
    throw new AppError(409, 'runtime_provider_mismatch', 'Choose the account again.')
  if (!model || model === 'default') return
  const pinned = config.cloud.aiProvider?.model

  if (!pinned || (model !== pinned && model !== managedPiModel(pinned)))
    throw new AppError(409, 'provider_model_denied', 'Choose an allowed model for this account.')

  return pinned
}

/**
 * The queued reply, or undefined when this send is not one for Ngertiin AI's queue.
 * A resent copy must reach the queue unchanged, so only what the client sent is passed on:
 * the queue matches the stored runtime itself. An offer never starts work on another account.
 */
export async function queueManagedSend(
  selection: Selection,
  send: Send,
): Promise<Response | undefined> {
  const { body, conversation, sessionId, streamId, teamId, userId } = send
  const connectionId = selection.boundProviderConnectionId
  const message = send.clientView.at(-1)

  if (
    !connectionId ||
    !isManagedConnection(connectionId) ||
    !message ||
    !teamId ||
    !waitsForComputer(selection, send)
  ) {
    refuseStrayOffer(send, connectionId)

    return
  }
  if (send.runOwnerUserId !== userId) throw providerAccessRevoked()
  const offer = reviewedOffer(body, connectionId, !conversation)
  const model = requestedModel(body)

  assertQueueable(message)
  if (conversation && send.context.decisionReplyTo)
    await assertDecisionUnanswered(conversation, send.context.decisionReplyTo, message.id)
  const { queueManagedTask } = await import('@/lib/cloud-compute/tasks')
  const operation = await queueManagedTask({
    teamId,
    userId,
    sessionId,
    connectionId,
    runtimeId: body.runtimeId,
    revision: offer?.revision,
    version: offer?.version,
    message: queuedChatItem(send, message),
    model,
    locale: send.context.locale,
  })

  logEvent('info', 'agent.chat.managed_queued', {
    user_id: userId,
    session_id: sessionId,
    message_id: message.id,
    stream_id: streamId,
    operation_id: operation.id,
  })

  return queuedChatReply(body, { status: 'queued', streamId: operation.streamId })
}
