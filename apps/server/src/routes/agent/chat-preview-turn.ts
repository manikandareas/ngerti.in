import { randomUUID } from 'node:crypto'

import './chat-preview-autonomous-runs'

import { agentConversations } from '@/lib/agent/db/shared'
import { recordLocalRuntimeTurn } from '@/lib/agent/devices/local-runtime/activity'
import { AgentJournal } from '@/lib/agent/journal-capture/journal'
import { beginProjectRun } from '@/lib/agent/projects/project-runs'
import { logError } from '@/lib/observability'
import { takeSteerSender } from '@/lib/agent/steer-senders'
import {
  previewRuntimeObservability,
  runClaudeCodePreviewPrompt,
} from '@/lib/claude-code-preview/agent-chat-runtime'
import { withoutEmptyTurnSentinel } from '@/lib/claude-code-preview/codex-turn-failure'
import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { consumeTurnUsage } from '@/lib/claude-code-preview/preview-agent-update'
import {
  createPreviewAssistantPartAccumulator,
  interruptToolSteps,
} from '@/lib/claude-code-preview/preview-transcript'
import { watchPreviewTurnPauses } from '@/lib/claude-code-preview/preview-turn-pause'
import { fallBackAfterFailure } from '@/lib/claude-code-preview/runtime-fallback'
import { noteOutdated, queuedRefusal, resentAfter } from '@/lib/claude-code-preview/runtime-refusal'
import { steeringReceipt } from '@/lib/claude-code-preview/steering-receipt'
import { createTurnDiagnostics } from '@/lib/claude-code-preview/turn-diagnostics'
import { RunHandoff } from '@/lib/lifecycle'

import { previewTurnAccess, renewPreviewTurnEnv } from './chat-preview-access'
import {
  finishPreviewTurn,
  persistHandedOffPreviewTurn,
  persistInterruptedPreviewTurn,
} from './chat-preview-finish'
import { installPreviewFrameConsumer } from './chat-preview-frame-consumer'
import {
  CONNECTION_LOST_TOOL_ERROR,
  HANDED_OFF,
  HANDED_OFF_TOOL_ERROR,
  handOffPreviewTurn,
  handedOff,
  lostToReattach,
} from './chat-preview-handoff'
import { carriedUserMessages, preparePreviewTurn } from './chat-preview-prepare'
import { createPreviewRunState, createPreviewToolLog, requeueUnsent } from './chat-preview-run'
import { handlePreviewToolUpdate, trackSteerCutOff } from './chat-preview-tool-update'
import { appendAgentRunError, appendAgentRunPhase } from './run-frames'
import { turnSnapshots } from './turn-snapshots'

import type { PreviewChatTurnArgs, TurnEnd } from './chat-preview-run'
import type { PreviewDecision } from '@/lib/claude-code-preview/decision-waiter'
import type { OpenAbPermissionHandler } from '@/lib/claude-code-preview/openab-acp-session'
import type { UIMessage } from 'ai'

export type { PreviewChatTurnArgs } from './chat-preview-run'

const ACP_STOP_REASONS = ['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled']

export async function runClaudeCodePreviewChatTurn(args: PreviewChatTurnArgs): Promise<TurnEnd> {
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
  const permissionRequest: OpenAbPermissionHandler = (request) => {
    return handleOpenAbPermissionRequest({
      userId: actorUserId,
      conversationOwnerUserId: userId,
      conversationId: sessionId,
      request,
      emit: state.emit,
      handleTool,
      signal: state.signal,
      onDecision: adopt,
    })
  }

  let workspaceRun: Awaited<ReturnType<typeof beginProjectRun>>
  const promptOnce = (beforePrompt?: (nativeSessionId: string) => Promise<void>) =>
    runClaudeCodePreviewPrompt({
      teamId,
      conversationId: sessionId,
      userId: actorUserId,
      conversationOwnerUserId: userId,
      locale: args.locale,
      message: prepared.message,
      text: prepared.text,
      attachments: prepared.attachments,
      freshSessionMessage: prepared.freshSessionMessage,
      endpoint: args.endpoint,
      mcpServers: access.mcpServers,
      runtime: {
        provider: args.endpoint.provider ?? 'claude-code',
        env: args.providerAdapterEnv
          ? { ...access.runtimeEnv, ...args.providerAdapterEnv }
          : access.runtimeEnv,
      },
      renewRuntimeEnv: renewPreviewTurnEnv(args, prepared),
      ...(prepared.systemPrompt ? { systemPrompt: prepared.systemPrompt } : {}),
      signal: state.signal,
      beforePrompt,
      onTextDelta: (delta, metadata) => {
        diagnostic.progress()
        steer.observe()
        acc.text += delta
        if (orderedParts.appendText(delta, metadata)) {
          state.emit({ type: 'text-start', messageId: metadata?.messageId, phase: metadata?.phase })
        }
        state.emit({ type: 'text-delta', delta })
      },
      onAgentUpdate: (update) => {
        if (update.kind === 'runtime-state') {
          workspaceRun?.observeRuntime(update.snapshot)
          diagnostic.observe()
          state.emit({ type: 'runtime-state', snapshot: desktops.with(update.snapshot) })

          return
        }
        if (!consumeTurnUsage(update, args.onTurnUsage)) return
        steer.observe(update)
        if (update.kind === 'steering') {
          // Placed in order now, attributed once its sender is read back by id.
          const placed = steeringReceipt(update.id, update.text)

          orderedParts.appendSteering(placed)
          void takeSteerSender(sessionId, update.id).then((metadata) => {
            const receipt = { ...placed, ...(metadata ? { metadata } : {}) }

            orderedParts.appendSteering(receipt)
            state.emit({ type: 'data-steering', data: receipt })
          })

          return
        }
        diagnostic.progress()
        if (update.kind === 'thought') {
          acc.reasoning += update.text
          orderedParts.appendReasoning(update.text)
          state.emit({ type: 'reasoning-delta', delta: update.text })

          return
        }
        handleTool(update)
      },
      onPermissionRequest: permissionRequest,
    })

  const persistInterrupted = async (error: unknown) =>
    persistInterruptedPreviewTurn({
      ...args,
      fileRuntimeId: args.endpoint.runtimeId,
      run: state.current(),
      text: acc.text,
      reasoning: acc.reasoning,
      orderedParts: withoutEmptyTurnSentinel(
        orderedParts.materialize(interruptToolSteps(toolLog.list())),
      ),
      toolSteps: toolLog.list(),
      finalStepStart: 0,
      steered,
      error,
      diagnostics: await diagnostic.finish(error),
      emit: state.emit,
      provider: args.endpoint.provider ?? 'claude-code',
    })

  const journal = new AgentJournal({
    userId: actorUserId,
    teamId,
    conversationId: sessionId,
    requestId,
    streamId: run.streamId,
    modelId: null,
  })
  const prompt = (async () => {
    await journal.turnStart({
      messageCount: args.messages.length,
      localToolsEnabled: args.localToolsEnabled === true,
    })
    try {
      workspaceRun = prepared.workspaceBound
        ? await beginProjectRun(
            { teamId, ownerId: userId },
            sessionId,
            args.endpoint.runtimeId,
            run.streamId,
            state.signal,
            args.messages.findLast((message) => message.role === 'user')?.id,
          )
        : undefined
      const result = await promptOnce(workspaceRun?.beforePrompt.bind(workspaceRun))
      if (workspaceRun) {
        await workspaceRun.finished(result).catch(async (error) => {
          logError('agent.project_checkpoint.settlement_failed', error, { session_id: sessionId })
          await workspaceRun?.interrupted().catch(() => {})
        })
      }
      const reason = ACP_STOP_REASONS.find((reason) => reason === result.stopReason)
      await journal.turnEnd({ finishReason: result.unsent ? 'unsent' : (reason ?? 'unknown') })

      return result
    } catch (err) {
      await workspaceRun
        ?.interrupted()
        .catch((error) =>
          logError('agent.project_checkpoint.interrupted_failed', error, { session_id: sessionId }),
        )
      await journal.turnEnd({ finishReason: state.signal.aborted ? 'aborted' : 'error' })
      throw err
    }
  })()

  try {
    if ((await Promise.race([prompt, handedOff(state.signal)])) === HANDED_OFF) {
      pauses.abort()
      state.unbind()
      await handOffPreviewTurn({
        ...args,
        fileRuntimeId: args.endpoint.runtimeId,
        runtimeUrl: args.endpoint.url,
        provider: args.endpoint.provider ?? 'claude-code',
        actorUserId,
        prompt,
        run: state.current(),
        orderedParts: orderedParts.materialize(
          interruptToolSteps(toolLog.list(), HANDED_OFF_TOOL_ERROR),
        ),
        steered,
      })
      await clearActiveTurn()

      return
    }
  } catch (err) {
    pauses.abort()
    if (lostToReattach(err, state.signal)) {
      await persistHandedOffPreviewTurn({
        ...args,
        fileRuntimeId: args.endpoint.runtimeId,
        run: state.current(),
        provider: args.endpoint.provider ?? 'claude-code',
        orderedParts: orderedParts.materialize(
          interruptToolSteps(toolLog.list(), CONNECTION_LOST_TOOL_ERROR),
        ),
        steered,
      })
      await clearActiveTurn()
      state.finish()

      return 'connection-lost'
    }
    await noteOutdated(err, args.endpoint.local)
    if (resentAfter(err, args)) await requeueUnsent(args, prepared.carried, steered)
    else await persistInterrupted(err)

    state.unbind()
    await clearActiveTurn()
    if (!state.handedOff()) await fallBackAfterFailure(sessionId, err, actorUserId)
    // Handoff errors belong to the continuation; the original run is closed.
    if (!state.handedOff()) throw queuedRefusal(err, args.queued)
    appendAgentRunError(state.current(), queuedRefusal(err, args.queued))
    state.finish()

    return
  }
  if (state.signal.aborted && !(state.signal.reason instanceof RunHandoff)) {
    pauses.abort()
    try {
      if (!(await prompt).unsent || !(await requeueUnsent(args, prepared.carried, steered, true)))
        await persistInterrupted(state.signal.reason)
    } finally {
      await clearActiveTurn()
    }
    state.finish()

    return
  }
  pauses.abort()

  await prepared.openPromptSuggestion()

  try {
    await finishPreviewTurn({
      ...args,
      fileRuntimeId: args.endpoint.runtimeId,
      requestId,
      startedAt,
      text: acc.text,
      reasoning: acc.reasoning,
      orderedParts: orderedParts.materialize(toolLog.list()),
      toolSteps: toolLog.list(),
      finalStepStart: 0,
      steered,
      memory: prepared.memory,
      emit: state.emit,
      onRuntimeComplete: state.finish,
      provider: args.endpoint.provider ?? 'claude-code',
    })
  } finally {
    await clearActiveTurn()
  }
  state.finish()
}
