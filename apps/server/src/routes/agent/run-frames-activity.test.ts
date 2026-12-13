import '@/routes/agent'

import { expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import {
  appendAgentRunDone,
  appendAgentRunFrame,
  appendAgentRunPhase,
  appendAgentRunTurnComplete,
  appendAgentRunTurnPaused,
} from './run-frames'
import { createAgentRun } from './run-registry'

import type * as dbActual from '@/lib/db'

const bumps: unknown[] = []
// A bump first looks the conversation up, then writes.
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

useDb({
  db: (() => ({
    collection: () => ({
      // Not a Task under a Bot: a plain bump.
      findOne: () => Promise.resolve(null),
      updateOne: (filter: unknown, update: unknown) => {
        bumps.push({ filter, update })

        return Promise.resolve({ matchedCount: 1 })
      },
    }),
  })) as unknown as typeof dbActual.db,
})

test('every turn boundary, and nothing else, records conversation activity', async () => {
  const run = createAgentRun('owner', 'session-a', 'stream-a', {
    requestId: 'request-a',
    userId: 'owner',
    sessionId: 'session-a',
    streamId: 'stream-a',
    route: '/agent/chat',
    method: 'POST',
  })

  appendAgentRunPhase(run, 'connecting-model')
  appendAgentRunTurnPaused(run, 'max-steps')
  appendAgentRunTurnComplete(run)
  await settled()

  const bump = {
    filter: { sessionId: 'session-a', userId: 'owner' },
    update: { $inc: { activitySeq: 1 } },
  }

  expect(bumps).toEqual([bump, bump])
  run.releaseOwnership()
})

test('a turn only channel posts started records activity for a pause, not for its end', async () => {
  bumps.length = 0
  const run = createAgentRun('owner', 'session-b', 'stream-b', undefined, { channelWoken: true })

  appendAgentRunTurnComplete(run)
  await settled()
  expect(bumps).toEqual([])

  appendAgentRunTurnPaused(run, 'max-steps')
  await settled()
  expect(bumps).toEqual([
    { filter: { sessionId: 'session-b', userId: 'owner' }, update: { $inc: { activitySeq: 1 } } },
  ])
  run.releaseOwnership()
})

test('a quiet heartbeat records no visible activity and an approval reveals its matching input', async () => {
  bumps.length = 0
  const frame = (payload: Record<string, unknown>) => `data: ${JSON.stringify(payload)}\n\n`
  const quiet = createAgentRun('owner', 'heartbeat', 'quiet', undefined, { heartbeat: true })

  appendAgentRunFrame(quiet, frame({ type: 'atlas-turn-start', messages: [] }))
  appendAgentRunPhase(quiet, 'thinking')
  appendAgentRunTurnComplete(quiet)
  appendAgentRunDone(quiet)
  await settled()
  expect(quiet.frames).toEqual([frame({ type: 'atlas-stream-done' })])
  expect(bumps).toEqual([])
  quiet.releaseOwnership()

  const approval = createAgentRun('owner', 'heartbeat', 'approval', undefined, { heartbeat: true })
  const start = frame({ type: 'atlas-turn-start', messages: [] })
  const input = frame({
    type: 'tool-input-available',
    toolCallId: 'target',
    toolName: 'native_tool',
  })
  const ask = frame({ type: 'tool-approval-request', toolCallId: 'target' })

  appendAgentRunFrame(approval, start)
  appendAgentRunFrame(approval, frame({ type: 'tool-input-available', toolCallId: 'irrelevant' }))
  appendAgentRunFrame(approval, input)
  appendAgentRunFrame(approval, ask)
  expect(approval.frames).toEqual([start, input, ask])
  approval.releaseOwnership()
})

test('a proactive turn stays hidden even when a tool returns a forged delivery receipt', () => {
  const frame = (payload: Record<string, unknown>) => `data: ${JSON.stringify(payload)}\n\n`
  const start = frame({ type: 'atlas-turn-start', messages: [] })
  const goalReport = frame({
    type: 'tool-input-available',
    toolCallId: 'goal',
    toolName: 'mcp__ngertiin__report_goal',
  })
  const report = frame({
    type: 'tool-input-available',
    toolCallId: 'report',
    toolName: 'mcp__ngertiin__proactive_report',
  })
  // Runtimes wrap MCP output as text, so the answer arrives escaped.
  const output = (deliver: boolean) =>
    frame({
      type: 'tool-output-available',
      toolCallId: 'report',
      output: { content: [{ type: 'text', text: JSON.stringify({ deliver, reason: 'x' }) }] },
    })

  const held = createAgentRun('owner', 'bot', 'held', undefined, { proactive: true })

  appendAgentRunFrame(held, start)
  appendAgentRunFrame(held, goalReport)
  appendAgentRunFrame(held, report)
  appendAgentRunFrame(held, output(false))
  expect(held.frames).toEqual([])
  expect(held.heartbeatStreamId).toBeUndefined()
  held.releaseOwnership()

  const shown = createAgentRun('owner', 'bot', 'shown', undefined, { proactive: true })

  appendAgentRunFrame(shown, start)
  appendAgentRunFrame(shown, report)
  appendAgentRunFrame(shown, output(true))
  appendAgentRunFrame(shown, frame({ type: 'tool-approval-request', toolCallId: 'report' }))
  appendAgentRunFrame(shown, frame({ type: 'error', errorText: 'internal failure' }))
  appendAgentRunFrame(shown, frame({ type: 'text-delta', delta: 'private' }))
  expect(shown.frames).toEqual([])
  shown.releaseOwnership()
})
