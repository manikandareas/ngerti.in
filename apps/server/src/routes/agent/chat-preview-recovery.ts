import { appendTranscriptMessages } from '@/lib/agent/db'
import { settleRoutine } from '@/lib/agent/routine-heartbeat'
import { settleWorkspaceGoals } from '@/lib/agent/workspace-goals'
import { settleBoardRun } from '@/lib/agent/workspace-board'
import { partsWithoutFailureNotice } from '@/lib/claude-code-preview/codex-turn-failure'
import {
  classifyPreviewInterruption,
  interruptToolSteps,
  previewAssistantMessageParts,
  turnInterruptedPart,
} from '@/lib/claude-code-preview/preview-transcript'
import { revealHeartbeat } from './run-frames'
import { traceAgentChatError } from './trace'
import { getFirstTranscriptMessage, uiMessagesToTranscript } from './transcript'
import { storedTranscriptTail } from './transcript-tail'
import type { AgentRun } from './types'
import type { PreviewToolStep } from '@/lib/claude-code-preview/preview-transcript'
import type { TurnDiagnostics } from '@/lib/claude-code-preview/turn-diagnostics'
import type { UIMessage } from 'ai'

/**
 * The id a run's reply is stored under: its stream's, which every client that
 * streamed the turn already knows. A client gives its live reply the same id, so
 * the stored transcript replaces it as the same message and nothing drawn in it
 * is thrown away. A turn handed on to another run stores one reply per run.
 */
export function replyMessageId(run: AgentRun): string {
  return run.streamId
}

/**
 * A turn that died (cancel, timeout, runtime error) still leaves what it did
 * so far in the transcript, plus a `turn-interrupted` part naming the cause —
 * otherwise a reopened conversation shows a user message with no answer and
 * no hint of what went wrong. The same part goes out as a stream frame for a
 * client still attached.
 */
export async function persistInterruptedPreviewTurn(args: {
  run: AgentRun
  diagnostics?: TurnDiagnostics
  sessionId: string
  teamId: string
  userId: string
  messages: UIMessage[]
  firstMessage: string
  locale: string
  provider: string
  fileRuntimeId?: string
  text: string
  reasoning: string
  /** Final partial segment parts in runtime arrival order. */
  orderedParts?: UIMessage['parts']
  toolSteps: PreviewToolStep[]
  finalStepStart: number
  steered: UIMessage[]
  error: unknown
  emit: (frame: Record<string, unknown>) => void
}): Promise<void> {
  const { run, sessionId, teamId, userId } = args

  if (run.proactive) {
    const scope = { teamId, sessionId, ownerId: userId }

    await settleWorkspaceGoals(scope, run.proactiveSourceStreamId ?? run.streamId, false)
    if (run.heartbeatStreamId) await settleRoutine(scope, run.heartbeatStreamId, 'failed')

    return
  }
  revealHeartbeat(run)
  const interruption = classifyPreviewInterruption(args.error, run.abortController.signal.aborted)
  const part = {
    ...turnInterruptedPart(`${run.streamId}:interrupted`, interruption),
    ...(args.diagnostics ? { diagnostics: args.diagnostics } : {}),
  }

  args.emit(part)
  const parts = [
    ...partsWithoutFailureNotice(
      args.orderedParts ??
        previewAssistantMessageParts({
          reasoning: args.reasoning,
          text: args.text,
          toolSteps: interruptToolSteps(args.toolSteps.slice(args.finalStepStart)),
        }),
      args.error,
    ),
    part as unknown as UIMessage['parts'][number],
  ]
  const transcriptMessages = uiMessagesToTranscript(
    [...args.messages, ...args.steered, { id: replyMessageId(run), role: 'assistant', parts }],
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

    args.emit(
      await storedTranscriptTail(sessionId, userId, teamId, stored, args.steered.length + 1),
    )
    await settleBoardRun({ teamId, sessionId, ownerId: userId }, run.streamId, 'interrupted')
    await settleWorkspaceGoals({ teamId, sessionId, ownerId: userId }, run.streamId, false)
    if (run.heartbeatStreamId)
      await settleRoutine({ teamId, sessionId, ownerId: userId }, run.heartbeatStreamId, 'failed')
  } catch (err) {
    traceAgentChatError('agent.chat.preview_interrupted_persist.error', err, run.trace, {
      message_count: transcriptMessages.length,
      reason: interruption.reason,
    })
  }
}

/**
 * A draining replica lets go of a turn the runtime is still running. What
 * streamed so far is saved as-is; the replica that adopts the session saves
 * the rest as the next assistant message. Delivery loss is not a terminal failure.
 */
export async function persistHandedOffPreviewTurn(args: {
  run: AgentRun
  sessionId: string
  teamId: string
  userId: string
  messages: UIMessage[]
  firstMessage: string
  locale: string
  provider: string
  fileRuntimeId?: string
  orderedParts: UIMessage['parts']
  steered: UIMessage[]
}): Promise<void> {
  if (args.run.proactive) return
  const transcriptMessages = uiMessagesToTranscript(
    [
      ...args.messages,
      ...args.steered,
      {
        id: replyMessageId(args.run),
        role: 'assistant' as const,
        parts: args.orderedParts,
      },
    ],
    args.fileRuntimeId
      ? { id: args.fileRuntimeId, firstOutputIndex: args.messages.length }
      : undefined,
  )

  try {
    await appendTranscriptMessages({
      sessionId: args.sessionId,
      userId: args.userId,
      teamId: args.teamId,
      title: '',
      firstMessage: getFirstTranscriptMessage(transcriptMessages, args.firstMessage || 'New chat'),
      messages: transcriptMessages,
      locale: args.locale,
      provider: args.provider,
      preserveTitle: true,
    })
  } catch (err) {
    traceAgentChatError('agent.chat.preview_handoff_persist.error', err, args.run.trace, {
      message_count: transcriptMessages.length,
    })
  }
}
