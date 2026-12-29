import { createHash } from 'node:crypto'
import type { WorkLink } from './work-binding'

// Keep each delivery and its replies on an individual turn. The sender can
// be acting on behalf of several conversations at once.
export function deliveredWorkId(messageId: string, source?: string) {
  if (
    source === 'agent.thread' &&
    /^(work|delegation|bot-assignment|review-feedback)-/.test(messageId)
  )
    return messageId
  if (source === 'agent.resource' && messageId.startsWith('work-answer-')) return messageId
}

// The same question has one answer turn, whether it was resolved in Code, Flow or Inbox.
export const answerTurnId = (sessionId: string, requestId: string) =>
  'work-answer-' +
  createHash('sha256')
    .update(JSON.stringify([sessionId, requestId]))
    .digest('hex')

export function workPromptIds(link: WorkLink) {
  return [
    link.messageId,
    link.review?.promptId,
    link.review?.pendingFeedback?.messageId,
    ...(link.answerTurns ?? []),
  ].filter((id): id is string => !!id)
}

async function flowPrompt(userId: string, sessionId: string, streamId: string) {
  const { agentConversations } = await import('./db/shared')

  return agentConversations().findOne(
    {
      userId,
      sessionId,
      'workspace.projectId': { $exists: false },
      'claudeCodePreviewContext.activeTurnStreamId': streamId,
      'claudeCodePreviewContext.activeWorkPromptId': { $exists: true },
    },
    { projection: { teamId: 1, 'claudeCodePreviewContext.activeWorkPromptId': 1 } },
  )
}

// Only the stream that asked can associate a decision with a dispatch. Never use the
// session's latest prompt, which could have come from another chat while delivery waited.
export async function linkWorkQuestion(
  userId: string,
  sessionId: string,
  streamId: string,
  requestId: string,
) {
  const { projectRuns } = await import('./projects/project-run-store')
  const run = await projectRuns().findOne(
    { ownerId: userId, sessionId, streamId },
    { projection: { promptMessageId: 1, teamId: 1, 'checkout.workspaceId': 1 } },
  )
  // Ordinary Flow Tasks have no checkout run. Their binding is valid only
  // while the original turn is active and matches the same server stream.
  const task = run ? undefined : await flowPrompt(userId, sessionId, streamId)
  const teamId = run?.teamId ?? task?.teamId
  const messageId = run?.promptMessageId ?? task?.claudeCodePreviewContext?.activeWorkPromptId

  if (!teamId || !messageId) return
  const { workLinks } = await import('./work-binding')

  const linked = await workLinks().findOneAndUpdate(
    {
      userId,
      teamId,
      targetId: sessionId,
      workspaceId: run ? run.checkout.workspaceId : { $exists: false },
      $or: [
        { messageId },
        { 'review.promptId': messageId },
        { 'review.pendingFeedback.messageId': messageId },
        { answerTurns: messageId },
      ],
    },
    { $addToSet: { questionIds: requestId, answerTurns: answerTurnId(sessionId, requestId) } },
    { projection: { originId: 1 } },
  )

  if (linked) {
    const { announceWork } = await import('./work-events')

    await announceWork(teamId, linked.originId)
  }
}
