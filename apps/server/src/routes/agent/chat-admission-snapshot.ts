import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import type { Context } from 'hono'
import type { AuthVariables } from '@/middleware/auth'

import { prepareChatAdmission } from './chat-admission'

export async function resolveAdmissionSnapshot(
  c: Context<{ Variables: AuthVariables }>,
  admission: Exclude<Awaited<ReturnType<typeof prepareChatAdmission>>, Response>,
) {
  const { body, id, userId, runOwnerUserId, conversationForResume } = admission

  // The runtime says whether it can take work; a new message also holds the session claim.
  const runtimeSnapshot = conversationForResume?.claudeCodePreview
    ? await conversationExecutionState(conversationForResume)
    : undefined

  if (body.resumeQueueRevision !== undefined) {
    if (
      !conversationForResume?.workspace?.projectId ||
      userId !== runOwnerUserId ||
      c.get('cliToken')?.kind === 'agent' ||
      !Number.isSafeInteger(body.resumeQueueRevision) ||
      body.resume ||
      body.continueAfterInterruption ||
      body.resumeReason ||
      body.decisionReplyTo ||
      body.messages.at(-1)?.role !== 'user'
    )
      throw new AppError(
        403,
        'queue_owner_required',
        'Only the task owner can resume with a new message.',
      )
    const { hasActiveAgentRunForSession } = await import('@/lib/agent/run-admission')

    if (
      (await hasActiveAgentRunForSession(userId, id)) ||
      (runtimeSnapshot &&
        (!runtimeSnapshot.actions?.send || runtimeSnapshot.state === 'disconnected'))
    )
      throw new AppError(409, 'stop_pending', 'Wait for confirmation that the agent is idle.')
  }

  return runtimeSnapshot
}
