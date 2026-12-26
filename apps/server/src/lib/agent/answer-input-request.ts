import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { notifyQuestionClosed } from '@/lib/push/notify'

import { getReadableConversation } from './db'
import { answerDecision } from './decision-answer'
import { canReplyIn } from './devices/conversation-computer'
import { createMessageMetadata } from './message-attribution'

import type { AgentConversation } from './db'
import type { DecisionAnswer } from './decision-answer'

/** The signed-in card and a one-use phone answer must agree on the exact question and its access. */
export async function answerInputRequest(args: {
  conversation: AgentConversation
  requestId: string
  userId: string
  signedIn: boolean
  answer: DecisionAnswer & { expected?: { category: string; version: string; originId?: string } }
}) {
  const { conversation, userId, requestId, signedIn, answer } = args
  const { sessionId, teamId } = conversation

  if (!teamId) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const current = conversation.inputRequests?.find((item) => item.id === requestId)
  const { expected, ...value } = answer

  if (current?.skillImport && !signedIn)
    throw new AppError(403, 'forbidden', 'Approve this installation in your signed-in account.')

  if (!current || current.status !== 'open')
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open.')
  if (
    (!expected && current.updatedAt) ||
    (expected &&
      (current.category !== expected.category ||
        (current.updatedAt ?? current.askedAt).toISOString() !== expected.version))
  )
    throw new AppError(
      409,
      'decision_changed',
      'This question changed. Refresh it before answering.',
    )
  if (expected?.originId) {
    const origin = await getReadableConversation(expected.originId, userId, teamId)
    const { canAnswerLinkedQuestion } = await import('@/lib/agent/work-feed')

    if (!origin || !(await canAnswerLinkedQuestion(origin, userId, sessionId, requestId)))
      throw new AppError(403, 'decision_access_changed', 'Open this question in your Inbox.')
  }
  if (conversation.archivedAt || conversation.memberArchivedAt?.[userId])
    throw new AppError(409, 'task_archived', 'Restore this task first.')
  if (conversation.workspace?.projectId) {
    const { requireProject } = await import('@/lib/agent/projects/store')
    const { resolveProjectComputer } = await import('@/lib/agent/projects/host')
    const scope = { ownerId: conversation.userId, teamId }
    const project = await requireProject(scope, conversation.workspace.projectId)

    if (project.archivedAt || project.unregisteredAt)
      throw new AppError(403, 'project_unavailable', 'Restore access to this Project first.')
    await resolveProjectComputer(scope, project.computer.deviceId, project.computer.ownerId)
  }
  const { sender } = await createMessageMetadata(userId, 'ngertiin')

  await answerDecision({
    conversation,
    requestId,
    answer: value,
    actor: { id: userId, displayName: sender.displayName, avatarURL: sender.avatarURL },
    teamId,
  })
  notifyQuestionClosed(sessionId, requestId)
  logEvent('info', 'agent.pending_decision.answered', {
    user_id: userId,
    session_id: sessionId,
    tool_call_id: requestId,
  })
}
