import { randomUUID } from 'node:crypto'
import { createChatPermission, noteChatPermissionNotGranted } from '@/lib/agent/chat-permission'
import { agentConversations } from '@/lib/agent/db/shared'
import { dmReplyPreview } from '@/lib/agent/dm-reply-preview'
import { recordLocalRuntimeTurn } from '@/lib/agent/devices/local-runtime/activity'
import { previewRuntimeObservability } from '@/lib/claude-code-preview/agent-chat-runtime'
import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { createPreviewAssistantPartAccumulator } from '@/lib/claude-code-preview/preview-transcript'
import { watchPreviewTurnPauses } from '@/lib/claude-code-preview/preview-turn-pause'
import { createTurnDiagnostics } from '@/lib/claude-code-preview/turn-diagnostics'
import { previewTurnAccess } from './chat-preview-access'
import { installPreviewFrameConsumer } from './chat-preview-frame-consumer'
import { carriedUserMessages, preparePreviewTurn } from './chat-preview-prepare'
import { createPreviewRunState, createPreviewToolLog } from './chat-preview-run'
import { handlePreviewToolUpdate, trackSteerCutOff } from './chat-preview-tool-update'
import { appendAgentRunPhase } from './run-frames'
import { traceAgentChatError } from './trace'
import { turnSnapshots } from './turn-snapshots'
import type { PreviewChatTurnArgs } from './chat-preview-run'
import type { PreviewDecision } from '@/lib/claude-code-preview/decision-waiter'
import type { OpenAbPermissionHandler } from '@/lib/claude-code-preview/openab-acp-session'
import type { UIMessage } from 'ai'

export async function preparePreviewDispatch(args: PreviewChatTurnArgs) {
  const { run, sessionId, teamId, userId } = args
  const actorUserId = args.actorUserId ?? userId
  const requestId = run.trace?.requestId ?? randomUUID()
  const startedAt = Date.now()
  const acc = { text: '', reasoning: '' }
  const orderedParts = createPreviewAssistantPartAccumulator()
  const toolLog = createPreviewToolLog()
  const state = createPreviewRunState({ run, userId, sessionId })
  const tracking = turnSnapshots(run, { sessionId, runtimeId: args.endpoint.runtimeId })
  const diagnostic = createTurnDiagnostics(
    {
      streamId: run.streamId,
      startedAt,
      runtimeId: args.endpoint.runtimeId,
    },
    () => ({
      ...previewRuntimeObservability(teamId, args.endpoint.provider, [args.endpoint.url]),
      toolSteps: () => toolLog.list(),
      aborted: state.signal.aborted,
    }),
  )
  const pauses = new AbortController()
  const steered: UIMessage[] = []
  const steer = trackSteerCutOff(state.emit, toolLog)

  appendAgentRunPhase(run, 'connecting-model')
  const [prepared, desktops] = await Promise.all([preparePreviewTurn(args, requestId), tracking])
  const clearActiveTurn = () => prepared.clearActiveTurn()

  installPreviewFrameConsumer(state, toolLog, prepared.memory)

  const access = await previewTurnAccess(args, prepared, () => state.unbind())

  if (args.endpoint.local)
    void recordLocalRuntimeTurn({
      ownerUserId: args.endpoint.local.userId,
      deviceId: args.endpoint.local.deviceId,
      teamId,
      sessionId,
      actorUserId,
    })
  steered.push(...carriedUserMessages(prepared.carried))
  appendAgentRunPhase(run, 'thinking')
  const adopt = async (decision: PreviewDecision) => {
    const previous = state.current().streamId

    if (!state.onResume(decision)) return
    const resumed = state.current()

    args.onRunHandoff?.(resumed)
    const stored = await agentConversations()
      .updateOne(
        {
          sessionId,
          userId,
          teamId,
          'claudeCodePreviewContext.activeTurnKey': requestId,
          'claudeCodePreviewContext.activeTurnStreamId': previous,
        },
        {
          $set: {
            'claudeCodePreviewContext.activeTurnStreamId': resumed.streamId,
            'claudeCodePreviewContext.activeTurnInitialStreamId': run.streamId,
          },
        },
      )
      .catch(() => null)

    if (!stored?.matchedCount) resumed.abortController.abort()
  }

  void watchPreviewTurnPauses({
    userId,
    sessionId,
    signal: pauses.signal,
    onPause: (wait) => {
      state.onPause(wait)
    },
    onResume: (_wait, decision) => adopt(decision),
  })

  const handleTool = (update: Parameters<typeof handlePreviewToolUpdate>[2]) => {
    handlePreviewToolUpdate(state.emit, toolLog, update)
    if (toolLog.list().some((step) => step.toolCallId === update.toolCallId)) {
      orderedParts.appendTool(update.toolCallId)
    }
  }
  const channelId = run.channelIds?.[0]
  const chat = channelId
    ? args.channelInput &&
      run.channelIds?.length === 1 &&
      (!args.channelInput.introductionChannelId ||
        (args.origin === 'trigger' && args.channelInput.introductionChannelId === channelId))
    : args.humanTurn && !args.channelTurn
  const chatTurn =
    chat && !args.resume && !run.proactive && !args.groupRoutineChannelId && actorUserId === userId
      ? {
          teamId,
          ownerId: userId,
          sessionId,
          requestId,
          channelId,
          introduction: Boolean(args.channelInput?.introductionChannelId),
        }
      : undefined
  const allowChat = chatTurn ? createChatPermission(chatTurn) : undefined
  const permissionRequest: OpenAbPermissionHandler = async (request) => {
    if (allowChat) {
      const { toolCallId } = request.toolCall
      const allowed = await allowChat(
        request,
        toolLog.states.get(toolCallId),
        state.current().streamId,
        state.signal,
      )

      if (allowed) {
        state.emit({
          type: 'authorization-decision',
          toolCallId,
          decision: 'allow',
          layer: 'chat',
          reason: 'This call only reads or replies in the active chat or presents a decision card.',
        })

        return { outcome: { outcome: 'selected', optionId: allowed.optionId } }
      }
    }

    return handleOpenAbPermissionRequest({
      userId: actorUserId,
      conversationOwnerUserId: userId,
      conversationId: sessionId,
      request,
      emit: state.emit,
      handleTool,
      signal: state.signal,
      onDecision: adopt,
      onNotGranted: (notice) => {
        if (!chatTurn?.channelId) return

        return noteChatPermissionNotGranted(
          chatTurn,
          state.current().streamId,
          state.signal,
          notice,
        ).catch((error: unknown) => {
          // A failed timeline write must never change the answer to the runtime.
          traceAgentChatError('agent.chat.permission_notice.error', error, run.trace, {})
        })
      },
    })
  }

  const privateChatId = prepared.accessOptions?.botDm
  const preview =
    privateChatId && !args.channelInput?.taskReportId && args.channelInput?.workPostIndices?.length
      ? dmReplyPreview(
          { ownerId: userId, teamId, sessionId },
          privateChatId,
          requestId,
          run.streamId,
          state.signal,
        )
      : undefined

  return {
    preview,
    run,
    sessionId,
    teamId,
    userId,
    actorUserId,
    requestId,
    startedAt,
    acc,
    orderedParts,
    toolLog,
    state,
    diagnostic,
    pauses,
    steered,
    steer,
    prepared,
    desktops,
    clearActiveTurn,
    access,
    handleTool,
    permissionRequest,
  }
}
