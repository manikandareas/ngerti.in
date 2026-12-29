import { liveAttachment } from '@/lib/agent/db/shared'
import { getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { readRuntimeStates } from '@/lib/claude-code-preview/runtime-state-store'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import type { Context } from 'hono'
import type { AuthVariables } from '@/middleware/auth'

import type { prepareChatAdmission } from './chat-admission'
import { freshSend } from './queueable-chat'

export async function resolveAdmissionSnapshot(
  c: Context<{ Variables: AuthVariables }>,
  admission: Exclude<Awaited<ReturnType<typeof prepareChatAdmission>>, Response>,
) {
  const { body, id, userId, runOwnerUserId, conversationForResume } = admission

  // A local claim plus a busy push can only queue a plain owner follow-up.
  // The queue probes the runtime again before delivery. Never admit a run,
  // resolve a decision or resume work on the strength of a cached snapshot.
  const session = liveAttachment(conversationForResume)?.openabSessionId

  if (
    session &&
    conversationForResume?.delegation?.flow &&
    conversationForResume.teamId &&
    userId === runOwnerUserId &&
    freshSend(admission) &&
    !body.decisionReplyTo &&
    body.resumeQueueRevision === undefined &&
    getLocalActiveAgentRun(runOwnerUserId, id, { claimsOnly: true })
  ) {
    const [busy] = await readRuntimeStates(conversationForResume.teamId, [session])

    if (
      busy?.schemaVersion === 2 &&
      busy.state === 'active' &&
      busy.actions?.send === false &&
      !busy.actions.reply &&
      // requestPending includes the current prompt. Only requests lists waits.
      !busy.requests?.length
    )
      return busy
  }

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
