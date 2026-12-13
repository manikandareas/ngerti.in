import '@/routes/agent'

import { expect, test } from 'bun:test'

import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useRedis } from '@/lib/test/doubles/redis'

import { handleExistingRun } from './chat-resume'
import {
  agentRuns,
  createAgentRun,
  registerAgentRun,
  scheduleAgentRunCleanup,
} from './run-registry'
import { streamAgentRunResponse } from './run-stream'

useRedis({ redisEnabled: () => false, withRedis: async () => null })
const done = 'data: {"type":"atlas-stream-done"}\n\n'
const requests: unknown[][] = []
const installRunStore = useAgentRunStore({
  streamAgentRunFromRedis: async (owner, streamId, offset, trace) => {
    requests.push([owner, streamId, offset, trace?.sessionId])
    trace?.span?.end()

    return new Response(done)
  },
})

test('the completed replay cache reclaims the older payload and a stalled reader can reattach', async () => {
  const active = createAgentRun('owner', 'session-active', 'stream-active')
  const older = createAgentRun('owner', 'session-old', 'stream-old')
  const recent = createAgentRun('owner', 'session-new', 'stream-new')
  const oversized = createAgentRun('owner', 'session-large', 'stream-large')
  const runs = [active, older, recent, oversized]
  const text = `data: {"type":"text-delta","delta":"${'x'.repeat(128 * 1024)}"}\n\n`
  const replay = [...Array<string>(72).fill(text), done]

  try {
    for (const run of runs) registerAgentRun(run)
    active.frames.push(text)
    const stalled = streamAgentRunResponse(older)

    older.frames = [...replay]
    older.done = true
    for (const subscriber of older.subscribers) subscriber.poke()
    older.lastAccessAt = 1
    scheduleAgentRunCleanup(older)
    expect(older.frames).toHaveLength(replay.length)
    expect(older.subscribers.size).toBe(1)

    recent.frames = [...replay]
    recent.done = true
    recent.lastAccessAt = 2
    scheduleAgentRunCleanup(recent)
    expect(older.completedReplayBytes).toBeNull()
    expect(older.frames).toHaveLength(0)
    expect(older.subscribers.size).toBe(0)
    const partial = await stalled.text()

    expect(partial).toContain(text)
    expect(partial).not.toContain(done)
    expect(recent.frames).toHaveLength(replay.length)
    expect(active.frames).toEqual([text])
    expect(active.abortController.signal.aborted).toBe(false)

    const params = {
      requestId: 'reattach',
      userId: 'owner',
      runOwnerUserId: 'owner',
      sessionId: older.sessionId,
      streamId: older.streamId,
      teamId: 'team',
      body: { id: older.sessionId, messages: [], resume: true, resumeFrom: 1 },
      readOnlyResume: false,
    }
    const attached = await handleExistingRun(older, params)

    expect(await attached?.text()).toBe(done)
    expect(requests).toEqual([['owner', older.streamId, 1, older.sessionId]])
    expect(() => handleExistingRun(older, { ...params, sessionId: recent.sessionId })).toThrow(
      'Stream id belongs to another conversation',
    )
    expect(requests).toHaveLength(1)
    installRunStore({ streamAgentRunFromRedis: async () => null })
    await expect(handleExistingRun(older, params)).rejects.toMatchObject({
      status: 409,
      code: 'stream_unresumable',
    })

    oversized.frames = [...replay, ...replay]
    oversized.done = true
    scheduleAgentRunCleanup(oversized)
    expect(oversized.frames).toHaveLength(0)
    expect(recent.frames).toHaveLength(replay.length)
  } finally {
    for (const run of runs) {
      clearTimeout(run.cleanupTimer)
      run.releaseOwnership()
      agentRuns.delete(run.key)
    }
  }
})

test('an oversized completed run can replay text and finish after trimming tool output', async () => {
  const run = createAgentRun('owner', 'session-tools', 'stream-tools')
  const output = 'a'.repeat(128 * 1024)
  const tool = {
    type: 'tool-output-available',
    toolCallId: 'read-file-1',
    output,
  }
  const toolFrame = `data: ${JSON.stringify(tool)}\n\n`
  const answer = 'data: {"type":"text-delta","delta":"Report generated."}\n\n'
  const count = 140

  try {
    registerAgentRun(run)
    run.frames.push(toolFrame)
    const live = streamAgentRunResponse(run).body!.getReader()
    const decoder = new TextDecoder()

    expect(decoder.decode((await live.read()).value)).toBe(': atlas-heartbeat\n\n')
    expect(decoder.decode((await live.read()).value)).toBe(toolFrame)
    await live.cancel()

    run.frames.push(...Array<string>(count - 1).fill(toolFrame), answer, done)
    run.done = true
    scheduleAgentRunCleanup(run)

    expect(run.frames).toHaveLength(count + 2)
    expect(run.completedReplayBytes).not.toBeNull()
    expect(run.completedReplayBytes!).toBeLessThan(100 * 1024)
    const attached = await handleExistingRun(run, {
      requestId: 'reattach-tools',
      userId: 'owner',
      runOwnerUserId: 'owner',
      sessionId: run.sessionId,
      streamId: run.streamId,
      teamId: 'team',
      body: { id: run.sessionId, messages: [], resume: true, resumeFrom: count - 1 },
      readOnlyResume: false,
    })
    const trimmed = { ...tool, output: { omitted: true, bytes: JSON.stringify(output).length } }

    expect(await attached?.text()).toBe(
      `: atlas-heartbeat\n\ndata: ${JSON.stringify(trimmed)}\n\n${answer}${done}`,
    )
  } finally {
    clearTimeout(run.cleanupTimer)
    run.releaseOwnership()
    agentRuns.delete(run.key)
  }
})
