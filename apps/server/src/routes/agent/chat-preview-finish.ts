// The tail of a Claude Code preview turn, mirroring the classic onFinish:
// persist the assistant message (and any steered exchange segments) with
// their tool steps, give the conversation a title, and record what the
// agent's memory tools did this turn.

import { appendTranscriptMessages } from '@/lib/agent/db'
import { deliverWaitingAnswers } from '@/lib/agent/deliver-waiting-answers'
import { mergePreviewMemoryActivity } from '@/lib/agent/memory-slots/preview-activity-store'
import { askPlanDecisions } from '@/lib/agent/plan-decision'
import { listPlansCreatedForConversation } from '@/lib/agent/plans'
import { heartbeatMayBeQuiet, settleRoutine } from '@/lib/agent/routine-heartbeat'
import { settleWorkspaceGoals } from '@/lib/agent/workspace-goals'
import { settleBoardRun } from '@/lib/agent/workspace-board'
import { completedTurnOutput } from '@/lib/claude-code-preview/empty-turn'
import { previewAssistantMessageParts } from '@/lib/claude-code-preview/preview-transcript'
import { finishPreviewTurnMemory } from './chat-preview-memory'
import { isHeartbeatPublicationTool, revealHeartbeat } from './run-frames'
import { traceAgentChatError } from './trace'
import { getFirstTranscriptMessage, uiMessagesToTranscript } from './transcript'
import { storedTranscriptTail } from './transcript-tail'
import type { PreviewTurnMemory } from './chat-preview-memory'
import type { AgentRun } from './types'
import type { PreviewToolStep } from '@/lib/claude-code-preview/preview-transcript'
import type { UIMessage } from 'ai'

import { replyMessageId } from './chat-preview-recovery'

function insertBeforeFinalText(
  parts: UIMessage['parts'],
  inserted: UIMessage['parts'],
): UIMessage['parts'] {
  if (inserted.length === 0) return parts
  const finalTextIndex = parts.findLastIndex((part) => part.type === 'text')

  if (finalTextIndex < 0) return [...parts, ...inserted]

  return [...parts.slice(0, finalTextIndex), ...inserted, ...parts.slice(finalTextIndex)]
}

export async function finishPreviewTurn(args: {
  run: AgentRun
  sessionId: string
  teamId: string
  userId: string
  messages: UIMessage[]
  firstMessage: string
  locale: string
  provider: string
  fileRuntimeId?: string
  requestId: string
  startedAt: number
  /** The final segment's text (after the last steering boundary). */
  text: string
  reasoning: string
  /** Final segment parts in runtime arrival order. */
  orderedParts?: UIMessage['parts']
  toolSteps: PreviewToolStep[]
  /** Index into toolSteps where the final segment begins. */
  finalStepStart: number
  /** Steered exchange segments (assistant/user), in order, before the final. */
  steered: UIMessage[]
  memory: PreviewTurnMemory | null
  emit: (frame: Record<string, unknown>) => void
  onRuntimeComplete?: () => void
}): Promise<void> {
  const { run, sessionId, teamId, userId } = args

  if (run.proactive) {
    const scope = { teamId, sessionId, ownerId: userId }
    const sourceId = run.proactiveSourceStreamId ?? run.streamId

    await settleWorkspaceGoals(scope, sourceId, true)
    if (run.heartbeatStreamId) await settleRoutine(scope, run.heartbeatStreamId, 'quiet')
    const { closeProactiveTurn } = await import('@/lib/agent/proactive-reports')

    await closeProactiveTurn(scope, sourceId).catch(() => {})
    args.onRuntimeComplete?.()
    void deliverWaitingAnswers(sessionId)

    return
  }
  const existingPlanIds = new Set(
    args.toolSteps.flatMap((step) => {
      if (step.toolName !== 'plan_create' || !step.output || typeof step.output !== 'object')
        return []
      const planId = (step.output as Record<string, unknown>).planId

      return typeof planId === 'string' ? [planId] : []
    }),
  )
  const nativePlans = await listPlansCreatedForConversation(sessionId, new Date(args.startedAt), {
    teamId,
    userId,
  }).catch(() => [])

  if (
    run.heartbeatStreamId &&
    run.deferredHeartbeat &&
    !nativePlans.length &&
    !args.steered.length &&
    !args.toolSteps.some(({ toolName }) => isHeartbeatPublicationTool(toolName))
  ) {
    const quiet = await heartbeatMayBeQuiet(
      { teamId, sessionId, ownerId: userId },
      run.heartbeatStreamId,
      args.text,
    ).catch((err: unknown) => {
      traceAgentChatError('agent.heartbeat.quiet_check_failed', err, run.trace, {})

      return false
    })

    if (quiet) {
      try {
        await settleRoutine(
          { teamId, sessionId, ownerId: userId },
          run.heartbeatStreamId,
          'quiet',
          args.text,
        )
        args.onRuntimeComplete?.()

        return
      } catch (err) {
        traceAgentChatError('agent.heartbeat.quiet_settle_failed', err, run.trace, {})
      }
    }
  }
  revealHeartbeat(run)
  const nativePlanSteps: PreviewToolStep[] = nativePlans
    .filter((plan) => !existingPlanIds.has(plan.id))
    .map((plan) => ({
      toolCallId: `ngertiin-plan-${plan.id}-${String(args.startedAt)}`,
      toolName: 'plan_create',
      input: { title: plan.title, overview: plan.overview },
      output: { planId: plan.id, status: plan.status },
    }))

  await askPlanDecisions(sessionId, userId, nativePlans, nativePlanSteps, run.streamId)
  const nativePlanParts = previewAssistantMessageParts({
    reasoning: '',
    text: '',
    toolSteps: nativePlanSteps,
  })
  const fallbackParts = previewAssistantMessageParts({
    reasoning: args.reasoning,
    text: args.text,
    toolSteps: args.toolSteps.slice(args.finalStepStart),
  })
  const orderedParts = args.orderedParts ?? fallbackParts
  // Native Plan records are discovered after the runtime finishes and have no
  // stream event to place them precisely. Preserve their previous position
  // immediately before the final answer instead of moving the answer's
  // interleaved commentary and tools around them.
  const { parts, steered } = completedTurnOutput(
    insertBeforeFinalText(orderedParts, nativePlanParts),
    args.steered,
  )

  const tail = [
    ...steered,
    // Preserve the completion boundary even when there is no visible output:
    // thread-delivery replay deduplicates messages before the last assistant.
    {
      id: replyMessageId(run),
      role: 'assistant' as const,
      parts: run.heartbeatStreamId
        ? parts.filter((part) => part.type !== 'text' || part.text.trim() !== 'HEARTBEAT_OK')
        : parts,
    },
  ]
  const transcriptMessages = uiMessagesToTranscript(
    [...args.messages, ...tail],
    args.fileRuntimeId
      ? { id: args.fileRuntimeId, firstOutputIndex: args.messages.length }
      : undefined,
  )

  try {
    const stored = await appendTranscriptMessages({
      sessionId,
      userId,
      teamId,
      title: '',
      firstMessage: getFirstTranscriptMessage(transcriptMessages, args.firstMessage || 'New chat'),
      messages: transcriptMessages,
      locale: args.locale,
      provider: args.provider,
      preserveTitle: true,
    })

    args.emit(await storedTranscriptTail(sessionId, userId, teamId, stored, tail.length))
    if (run.heartbeatStreamId)
      await settleRoutine(
        { teamId, sessionId, ownerId: userId },
        run.heartbeatStreamId,
        'reported',
        args.text,
      )
    await settleBoardRun({ teamId, sessionId, ownerId: userId }, run.streamId, 'completed')
    await settleWorkspaceGoals({ teamId, sessionId, ownerId: userId }, run.streamId, true)
  } catch (err) {
    traceAgentChatError('agent.chat.preview_transcript_persist.error', err, run.trace, {
      message_count: transcriptMessages.length,
    })
  }
  // The durable answer is now available to every replica. Memory enrichment
  // must not prolong runtime execution in the UI.
  args.onRuntimeComplete?.()
  // The agent can run again: an answer that waited for it goes next.
  void deliverWaitingAnswers(sessionId)
  if (args.memory) {
    const accumulator = args.memory.turnMemory.accumulator

    if (accumulator) {
      await mergePreviewMemoryActivity(accumulator, sessionId, args.requestId).catch(
        (err: unknown) => {
          traceAgentChatError('agent.chat.preview_memory_activity_merge.error', err, run.trace, {})
        },
      )
    }
    void finishPreviewTurnMemory({
      sessionId,
      userId,
      teamId,
      requestId: args.requestId,
      memory: args.memory,
      emitFrame: args.emit,
    }).catch((err: unknown) => {
      traceAgentChatError('agent.chat.preview_memory_finish.error', err, run.trace, {})
    })
  }
}

export { persistInterruptedPreviewTurn, persistHandedOffPreviewTurn } from './chat-preview-recovery'
