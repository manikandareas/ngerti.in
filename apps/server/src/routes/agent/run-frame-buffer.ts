import { bumpConversationActivity } from '@/lib/agent/db/read-state'
import { mirrorAgentRunFrame } from '@/lib/agent/run-store'
import { logError } from '@/lib/observability'
import { notifyApprovalRequested } from '@/lib/push/notify'
import {
  AGENT_STREAM_DONE_EVENT,
  AGENT_TURN_COMPLETE_EVENT,
  AGENT_TURN_PAUSED_EVENT,
  AGENT_TURN_START_EVENT,
} from './constants'
import { traceAgentChatEvent } from './trace'
import type { AgentRun } from './types'

export function appendAgentRunFrame(run: AgentRun, frame: string) {
  // Once a run is done, drop late frames (e.g. buffered chunks after an abort)
  // so nothing lands after the terminal paused/done frame in frames + Redis.
  if (run.done) {
    traceAgentChatEvent('warn', 'agent.chat.run.late_frame_dropped', run.trace, {
      frame_type: agentRunFrameType(frame),
      frame_bytes: frame.length,
      frame_count: run.frames.length,
      last_finish_reason: run.lastFinishReason,
      run_age_ms: Date.now() - run.createdAt,
    })

    return
  }
  const frameType = agentRunFrameType(frame)

  // Even a repeat shows the producer is alive, which the stall sweeper reads.
  run.lastAccessAt = Date.now()
  run.lastFrameAt = run.lastAccessAt
  if (run.proactive) {
    // Even tool output, interruption and pause frames stay private.
    if (frameType === AGENT_STREAM_DONE_EVENT) run.frames.push(frame)

    return
  }
  // The stored reply delivers heartbeat text after interpreting the quiet marker.
  if (
    run.heartbeatStreamId &&
    (frameType?.startsWith('text-') || frameType?.startsWith('reasoning-'))
  )
    return
  if (run.deferredHeartbeat) {
    const held = run.deferredHeartbeat

    if (frameType === AGENT_TURN_START_EVENT) held.start = frame
    if (frameType === AGENT_STREAM_DONE_EVENT) run.frames.push(frame)
    if (frameType === 'tool-input-available' || frameType === 'tool-approval-request') {
      const { toolCallId, toolName } = JSON.parse(frame.slice('data: '.length)) as {
        toolCallId?: string
        toolName?: string
      }

      if (frameType === 'tool-approval-request' || isHeartbeatPublicationTool(toolName)) {
        revealHeartbeat(run, toolCallId)
      } else if (toolCallId && frame.length <= 32768) {
        const oldest = held.toolInputs.keys().next().value

        if (held.toolInputs.size >= 16 && oldest) held.toolInputs.delete(oldest)
        held.toolInputs.set(toolCallId, frame)
      }
    }
    if (frameType === 'error' || frameType === AGENT_TURN_PAUSED_EVENT) revealHeartbeat(run)
    if (run.deferredHeartbeat) return
  }
  const kept = frameType === 'runtime-state' ? changedRuntimeState(run, frame) : frame

  if (kept === undefined) return
  run.frames.push(kept)
  mirrorAgentRunFrame(run.userId, run.streamId, kept, run.sessionId)

  if (
    frameType === 'error' ||
    frameType === AGENT_STREAM_DONE_EVENT ||
    frameType === AGENT_TURN_COMPLETE_EVENT ||
    frameType === AGENT_TURN_PAUSED_EVENT
  ) {
    traceAgentChatEvent('info', 'agent.chat.run.terminal_frame_appended', run.trace, {
      frame_type: frameType,
      frame_count: run.frames.length,
      frame_bytes: frame.length,
      last_finish_reason: run.lastFinishReason,
      run_age_ms: Date.now() - run.createdAt,
    })
  }
  // A turn a channel woke answers in the channel; its own conversation has nothing
  // new for its owner. A pause can still need the owner, so it counts.
  if (
    frameType === AGENT_TURN_PAUSED_EVENT ||
    (frameType === AGENT_TURN_COMPLETE_EVENT && !run.channelWoken)
  ) {
    recordConversationActivity(run)
  }
  if (frameType === 'tool-approval-request') {
    notifyApprovalRequested(run)
  }
  for (const subscriber of run.subscribers) subscriber.poke()
}

export function isHeartbeatPublicationTool(name?: string): boolean {
  return /(?:^|__)(?:request_user_decision|render_artifact|render_chart|plan_create|report_goal)$/.test(
    name ?? '',
  )
}

export function revealHeartbeat(run: AgentRun, toolCallId?: string) {
  const held = run.deferredHeartbeat

  if (!held || run.proactive) return
  run.deferredHeartbeat = undefined
  if (held.start) appendAgentRunFrame(run, held.start)
  const requiredTool = toolCallId && held.toolInputs.get(toolCallId)

  if (requiredTool) appendAgentRunFrame(run, requiredTool)
}

/** Drop a repeat, and unchanged commands: clients keep the last list (an empty one is `[]`). */
function changedRuntimeState(run: AgentRun, frame: string): string | undefined {
  const payload = JSON.parse(frame.slice('data: '.length)) as {
    snapshot?: { commands?: unknown }
  }
  const snapshot = JSON.stringify(payload.snapshot)

  if (snapshot === run.lastRuntimeSnapshot) return undefined
  run.lastRuntimeSnapshot = snapshot
  if (payload.snapshot?.commands === undefined) return frame
  const commands = JSON.stringify(payload.snapshot.commands)

  if (commands !== run.lastRuntimeCommands) {
    run.lastRuntimeCommands = commands

    return frame
  }
  const { commands: _unchanged, ...rest } = payload.snapshot

  return `data: ${JSON.stringify({ ...payload, snapshot: rest })}\n\n`
}

function recordConversationActivity(run: AgentRun) {
  run.activityRecorded = bumpConversationActivity(run.sessionId, run.userId).catch(
    (err: unknown) => {
      logError('agent.conversation.activity_bump_failed', err, {
        session_id: run.sessionId,
        stream_id: run.streamId,
      })
    },
  )
}

export function agentRunFrameType(frame: string): string | undefined {
  if (frame.startsWith(':')) return 'comment'
  if (!frame.startsWith('data: ')) return undefined
  try {
    const payload = JSON.parse(frame.slice('data: '.length).trimEnd()) as { type?: unknown }

    return typeof payload.type === 'string' ? payload.type : undefined
  } catch {
    return 'malformed'
  }
}
