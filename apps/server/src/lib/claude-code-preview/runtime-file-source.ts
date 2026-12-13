import { agentMessages } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** The runtime a persisted message came from. Placement changes are stored oldest first. */
export async function conversationFileSource(conversation: AgentConversation, messageId: string) {
  const message = await agentMessages().findOne(
    { sessionId: conversation.sessionId, userId: conversation.userId, messageId },
    { projection: { fileRuntimeId: 1, createdAt: 1 } },
  )

  if (!message)
    throw new AppError(
      404,
      'file_source_message_missing',
      'The message that linked this file is unavailable.',
    )

  let runtimeId = conversation.runtimeId
  let runtimeLabel = conversation.runtimeLabel
  const history = conversation.settingsHistory ?? []

  if (message.fileRuntimeId) {
    if (message.fileRuntimeId !== runtimeId) {
      const recorded = history.findLast(
        (change) => change.runtime?.from?.id === message.fileRuntimeId,
      )

      runtimeLabel = recorded?.runtime?.from?.label
    }
    runtimeId = message.fileRuntimeId

    return {
      runtimeId,
      runtimeLabel,
      title: conversation.title,
      historical: runtimeId !== conversation.runtimeId,
    }
  }
  let hasRecordedMoves = false

  for (let i = history.length - 1; i >= 0; i--) {
    const change = history[i]!
    const from = change.runtime?.from

    if (!from || !change.runtime?.to) continue
    hasRecordedMoves = true
    if (message.createdAt > change.at) break
    runtimeId = from.id
    runtimeLabel = from.label
  }
  const lastMove = conversation.runtimeMigration

  if (!hasRecordedMoves && lastMove?.fromRuntimeId && message.createdAt <= lastMove.movedAt) {
    runtimeId = lastMove.fromRuntimeId
    runtimeLabel = undefined
  }
  if (!runtimeId)
    throw new AppError(404, 'file_source_unavailable', 'This message has no source runtime.')

  return {
    runtimeId,
    runtimeLabel,
    title: conversation.title,
    historical: runtimeId !== conversation.runtimeId,
  }
}
