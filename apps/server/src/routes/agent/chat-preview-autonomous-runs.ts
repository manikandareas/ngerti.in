// Runs for turns the runtime starts on its own (wakeups, background tasks, or
// a turn adopted from a replica that shut down) and their durable transcript.
import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { wakeAfterTurn } from '@/lib/agent/channel-chat'
import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { beginObservedProjectRun } from '@/lib/agent/projects/runtime-project-runs'
import {
  setClaudeCodeAutonomousPermissionHandler,
  setClaudeCodeAutonomousUpdateHandler,
} from '@/lib/claude-code-preview/agent-chat-runtime'
import { logError } from '@/lib/observability'

import { createClaudeCodeAutonomousUpdateHandler } from './chat-preview-autonomous'
import { registerBackgroundToolPersistence } from './chat-preview-background-tools'
import { createPreviewRunState, createPreviewToolLog } from './chat-preview-run'
import { consumePreviewToolPresentation, handlePreviewToolUpdate } from './chat-preview-tool-update'
import { createAgentRun, registerAgentRun } from './run-registry'

import type { ClaudeCodeAutonomousContext } from '@/lib/claude-code-preview/agent-chat-runtime'

const projectObservation = (context: ClaudeCodeAutonomousContext) => ({
  scope: { teamId: context.teamId, ownerId: context.conversationOwnerUserId },
  sessionId: context.conversationId,
  runtimeId: context.fileRuntimeId,
  nativeSessionId: context.nativeSessionId,
  runtimeUrl: context.runtimeUrl,
  snapshot: context.runtimeSnapshot,
})

export const autonomous = createClaudeCodeAutonomousUpdateHandler({
  begin: (context: ClaudeCodeAutonomousContext, messageId: string) => {
    const streamId = randomUUID()
    const run = createAgentRun(
      context.conversationOwnerUserId,
      context.conversationId,
      streamId,
      {
        requestId: randomUUID(),
        userId: context.userId,
        sessionId: context.conversationId,
        teamId: context.teamId,
        streamId,
        route: 'claude-code/autonomous',
        method: 'RUNTIME',
      },
      // Shown live, but never a claim: a turn that missed its end must not hold the session.
      { runtimeOwned: true },
    )

    registerAgentRun(run)
    const state = createPreviewRunState({
      run,
      userId: context.conversationOwnerUserId,
      sessionId: context.conversationId,
    })
    const tools = createPreviewToolLog()
    let ended = false
    const checkpoint = trackAgentProducer(() =>
      beginObservedProjectRun(projectObservation(context), streamId, () => !ended),
    ).catch((error) => {
      logError('agent.project_checkpoint.runtime_begin_failed', error, {
        session_id: context.conversationId,
        stream_id: streamId,
      })

      return undefined
    })

    state.consumeFrames((frame) => consumePreviewToolPresentation(state.emit, tools, frame))

    state.emit({ type: 'atlas-autonomous-turn-start', messageId })
    state.emit({ type: 'phase', phase: 'thinking' })

    return {
      emit: state.emit,
      finish: (end) => {
        ended = true
        void trackAgentProducer(async () => {
          await (
            await checkpoint
          )?.finish({ complete: end.complete, observation: projectObservation(end.context) })
        }).catch((error) =>
          logError('agent.project_checkpoint.runtime_end_failed', error, {
            session_id: context.conversationId,
            stream_id: streamId,
          }),
        )
        state.finish()
        // What it posted in channels this turn wakes their other agents now, once.
        void wakeAfterTurn(context.conversationId).catch((err: unknown) => {
          logError('agent.channel.wake_after_turn_failed', err, {
            session_id: context.conversationId,
          })
        })
      },
      handleTool: (toolUpdate) => {
        handlePreviewToolUpdate(state.emit, tools, toolUpdate)
      },
      toolSteps: tools.list,
    }
  },
})

registerBackgroundToolPersistence()

// An observer can reattach after the producer has gone away. The last origin
// survives cleanup of the active turn key, so late output stays private too.
setClaudeCodeAutonomousUpdateHandler(async (event) => {
  const conversation = await agentConversations().findOne(
    {
      teamId: event.teamId,
      userId: event.conversationOwnerUserId,
      sessionId: event.conversationId,
    },
    { projection: { 'claudeCodePreviewContext.activeTurnKind': 1 } },
  )

  if (!conversation || conversation.claudeCodePreviewContext?.activeTurnKind === 'proactive') return

  return autonomous.update(event)
})
setClaudeCodeAutonomousPermissionHandler(autonomous.permission)
