import './chat-preview-autonomous-runs'
import { AgentJournal } from '@/lib/agent/journal-capture/journal'
import { beginProjectRun } from '@/lib/agent/projects/project-runs'
import { logError } from '@/lib/observability'
import { takeSteerSender } from '@/lib/agent/steer-senders'
import { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import { withoutEmptyTurnSentinel } from '@/lib/claude-code-preview/codex-turn-failure'
import { consumeTurnUsage } from '@/lib/claude-code-preview/preview-agent-update'
import { interruptToolSteps } from '@/lib/claude-code-preview/preview-transcript'
import { fallBackAfterFailure } from '@/lib/claude-code-preview/runtime-fallback'
import { noteOutdated, queuedRefusal, resentAfter } from '@/lib/claude-code-preview/runtime-refusal'
import { steeringReceipt } from '@/lib/claude-code-preview/steering-receipt'
import { RunHandoff } from '@/lib/lifecycle'
import { renewPreviewTurnEnv } from './chat-preview-access'
import {
  finishPreviewTurn,
  persistHandedOffPreviewTurn,
  persistInterruptedPreviewTurn,
} from './chat-preview-finish'
import {
  CONNECTION_LOST_TOOL_ERROR,
  HANDED_OFF,
  HANDED_OFF_TOOL_ERROR,
  handOffPreviewTurn,
  handedOff,
  lostToReattach,
} from './chat-preview-handoff'
import { requeueUnsent } from './chat-preview-run'
import { appendAgentRunError } from './run-frames'
import type { PreviewChatTurnArgs, TurnEnd } from './chat-preview-run'

import { preparePreviewDispatch } from './chat-preview-dispatch'

export type { PreviewChatTurnArgs } from './chat-preview-run'

const ACP_STOP_REASONS = ['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled']

export async function runClaudeCodePreviewChatTurn(args: PreviewChatTurnArgs): Promise<TurnEnd> {
  const dispatch = await preparePreviewDispatch(args)
  const {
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
    preview,
  } = dispatch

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
          state.emit({ type: 'reasoning-delta', delta: '' })

          return
        }
        preview?.observe(update)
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
    } finally {
      preview?.close()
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
