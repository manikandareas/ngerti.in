import { expect, test } from 'bun:test'

import { streamAgentRunResponse } from './run-stream'

import type { AgentRun } from './types'

test('the local SSE subscriber encodes on demand and still drains a finished run', async () => {
  const value = 'Z'.repeat(16 * 1024)
  const frames = Array.from(
    { length: 20 },
    (_, index) => `data: ${JSON.stringify({ type: 'text-delta', index, value })}\n\n`,
  )
  let readCount = 0
  const stored = new Proxy(frames, {
    get(target, name, receiver) {
      if (typeof name === 'string' && /^\d+$/.test(name)) readCount++

      return Reflect.get(target, name, receiver)
    },
  })
  const run = {
    frames: stored,
    streamId: 'stream',
    createdAt: Date.now(),
    done: true,
    subscribers: new Set(),
  } as AgentRun
  const response = streamAgentRunResponse(run, 2)

  expect(readCount).toBeLessThan(10)
  const body = await response.text()

  expect(body).not.toContain('"index":1,')
  expect(body).toContain('"index":2,')
  expect(body).toContain('"index":19,')
  expect(readCount).toBe(18)
  expect(run.subscribers.size).toBe(0)
})
