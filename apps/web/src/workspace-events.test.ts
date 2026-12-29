import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  followWorkspaceAgentChanges,
  onWorkspaceAgentChanges,
  onWorkspaceReply,
  stopWorkspaceAgentChanges,
  workspaceEvents,
} from './workspace-events.ts'
import {
  onWorkspaceTurn,
  reportWorkspaceTurnFailure,
  startWorkspaceTurn,
  stopWorkspaceTurnReaders,
} from './workspace-turn.ts'

test('terminal chat failure reporting uses the original stream and never starts another run', async () => {
  const originalFetch = globalThis.fetch
  const payload = {
    sessionId: 'session-1',
    phase: 'auto_resume_exhausted',
    message: 'Run disconnected',
  }
  let calls = 0

  globalThis.fetch = (async (url, init) => {
    calls++
    assert.equal(url, '/_workspace/agent/chat/stream-1/report-failure')
    assert.equal(init?.method, 'POST')
    assert.deepEqual(JSON.parse(String(init?.body)), payload)
    if (calls === 1) return Response.json({ ok: true })
    throw new Error('Fixture network unavailable')
  }) as typeof fetch

  try {
    await reportWorkspaceTurnFailure('', payload)
    assert.equal(calls, 0)
    await reportWorkspaceTurnFailure('stream-1', payload)
    await reportWorkspaceTurnFailure('stream-1', payload)
    assert.equal(calls, 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('workspace streams preserve frames split across chunks and ignore heartbeats', async () => {
  const raw = new TextEncoder().encode(
    ': heartbeat\r\n\r\ndata: {"sessionId":"sesi 🌱"}\r\n\r\ndata: [DONE]\n\n',
  )
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of raw) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })

  assert.deepEqual(await Array.fromAsync(workspaceEvents(body)), [{ sessionId: 'sesi 🌱' }])
})

test('a change source that closes immediately falls back and retries without a tight loop', async () => {
  const originalFetch = globalThis.fetch
  let requests = 0
  const states: boolean[] = []

  globalThis.fetch = (async () => {
    requests++

    return new Response(': ready\n\n')
  }) as typeof fetch
  const unsubscribe = onWorkspaceAgentChanges(({ connected }) => {
    if (connected !== undefined) states.push(connected)
  })
  const stop = followWorkspaceAgentChanges('failed-source')

  try {
    await new Promise((resolve) => setTimeout(resolve, 1150))
    assert.equal(requests, 2)
    assert.deepEqual(states, [true, false, true, false])
  } finally {
    stop()
    unsubscribe()
    globalThis.fetch = originalFetch
  }
})

test('workspace Team changes are shared by panes and released on the last unmount', async () => {
  const originalFetch = globalThis.fetch
  const requests: {
    url: string
    signal: AbortSignal
    body: ReadableStreamDefaultController<Uint8Array>
  }[] = []
  const received: unknown[] = []
  const drafts: unknown[] = []
  const stopReplies = onWorkspaceReply((event) => drafts.push(event))
  const unsubscribe = onWorkspaceAgentChanges((event) => received.push(event))
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

  globalThis.fetch = (async (input, init) => {
    const signal = init?.signal

    assert.ok(signal)

    return new Response(
      new ReadableStream<Uint8Array>({
        start(body) {
          requests.push({ url: String(input), signal, body })
          signal.addEventListener('abort', () => body.close(), { once: true })
        },
      }),
    )
  }) as typeof fetch

  try {
    const releaseSidebar = followWorkspaceAgentChanges('team-a')
    const releaseChat = followWorkspaceAgentChanges('team-a')

    await settle()
    assert.equal(requests.length, 1)
    releaseSidebar()
    releaseSidebar()
    assert.equal(requests[0]?.signal.aborted, false)

    releaseChat()
    assert.equal(requests[0]?.signal.aborted, true)
    const releaseNewTeam = followWorkspaceAgentChanges('team-b')

    await settle()
    assert.equal(requests[1]?.url, '/_workspace/teams/team-b/agent-changes')
    requests[1]?.body.enqueue(
      new TextEncoder().encode(
        'data: {"sessionId":"chat-b","replyPreview":{"botId":"bot","id":"one","text":"Hello"}}\n\ndata: {"sessionId":"chat-b","replyPreview":{"id":"invalid"}}\n\ndata: {"sessionId":"chat-b","replyPreview":null}\n\n',
      ),
    )
    await settle()
    assert.deepEqual(drafts, [
      { teamId: 'team-b', sessionId: 'chat-b', botId: 'bot', id: 'one', text: 'Hello', posted: false },
    ])
    requests[1]?.body.enqueue(
      new TextEncoder().encode(
        'data: {"sessionId":"chat-b","listingChanged":true,"listingOnly":true}\n\ndata: {"sessionId":"chat-b","workOnly":true,"revision":"2026-12-29T01:00:00.000Z"}\n\n',
      ),
    )
    requests[1]?.body.enqueue(
      new TextEncoder().encode(
        'data: {"projectRegistry":true}\n\ndata: {"sessionId":"task","workspaceChanged":true}\n\n',
      ),
    )
    await settle()
    assert.deepEqual(received, [
      { teamId: 'team-a', sessionId: null, connected: true },
      { teamId: 'team-a', sessionId: null, connected: false },
      { teamId: 'team-b', sessionId: null, connected: true },
      { teamId: 'team-b', sessionId: 'chat-b', listingChanged: true, listingOnly: true },
      {
        teamId: 'team-b',
        sessionId: 'chat-b',
        workOnly: true,
        revision: '2026-12-29T01:00:00.000Z',
      },
      { teamId: 'team-b', sessionId: null, projectRegistry: true },
      { teamId: 'team-b', sessionId: 'task', workspaceChanged: true },
    ])

    stopWorkspaceAgentChanges()
    const releaseAfterSignIn = followWorkspaceAgentChanges('team-b')

    releaseNewTeam()
    assert.equal(requests[1]?.signal.aborted, true)
    assert.equal(requests[2]?.signal.aborted, false)
    releaseAfterSignIn()
    assert.equal(requests[2]?.signal.aborted, true)
    await settle()
  } finally {
    stopReplies()
    stopWorkspaceAgentChanges()
    unsubscribe()
    globalThis.fetch = originalFetch
  }
})

test('workspace chat resumes after the last complete frame and accepts a terminal frame without the envelope', async () => {
  const originalFetch = globalThis.fetch
  const requests: unknown[] = []
  const received: unknown[] = []
  const first = { type: 'text-delta', delta: 'one' }
  const second = { type: 'text-delta', delta: 'two' }
  const complete = { type: 'atlas-turn-complete' }
  const messages = [{ role: 'user', content: 'Continue this task.' }]

  globalThis.fetch = (async (_input, init) => {
    const body = JSON.parse(String(init?.body))

    requests.push(body)

    return new Response(
      body.resume
        ? `data: ${JSON.stringify(second)}\n\ndata: ${JSON.stringify(complete)}\n\n`
        : `: heartbeat\n\ndata: ${JSON.stringify(first)}\n\ndata: {"type":`,
    )
  }) as typeof fetch
  const unsubscribe = onWorkspaceTurn(({ event }) => received.push(event))

  try {
    await startWorkspaceTurn({
      streamId: 'run-reconnect',
      sessionId: 'session-resume',
      teamId: 'team-1',
      messages,
      continueAfterInterruption: true,
      resumeReason: 'approval-decision',
    })
    assert.equal(requests.length, 2)
    assert.deepEqual(requests[0], {
      id: 'session-resume',
      streamId: 'run-reconnect',
      teamId: 'team-1',
      messages,
      continueAfterInterruption: true,
      resumeReason: 'approval-decision',
      clientCapabilities: { serverQueue: true },
    })
    assert.deepEqual(requests[1], {
      id: 'session-resume',
      streamId: 'run-reconnect',
      teamId: 'team-1',
      messages: [],
      resume: true,
      resumeFrom: 1,
    })
    assert.deepEqual(received, [
      { type: 'sse', data: first },
      { type: 'sse', data: second },
      { type: 'sse', data: complete },
      { type: 'end' },
    ])
  } finally {
    unsubscribe()
    globalThis.fetch = originalFetch
  }
})

test('workspace chat checks the existing run when the initial POST loses its response', async () => {
  const originalFetch = globalThis.fetch
  const requests: unknown[] = []
  const received: unknown[] = []

  globalThis.fetch = (async (_input, init) => {
    requests.push(JSON.parse(String(init?.body)))
    if (requests.length === 1) throw new TypeError('Failed to fetch')

    return Response.json(
      { error: { code: 'stream_not_resumable', message: 'Run unavailable.' } },
      { status: 409 },
    )
  }) as typeof fetch
  const unsubscribe = onWorkspaceTurn(({ event }) => received.push(event))

  try {
    await startWorkspaceTurn({
      streamId: 'run-uncertain',
      sessionId: 'session-1',
      messages: [{ role: 'user' }],
    })
    assert.equal(requests.length, 2)
    assert.deepEqual(requests[1], {
      id: 'session-1',
      streamId: 'run-uncertain',
      messages: [],
      resume: true,
      resumeFrom: 0,
    })
    assert.deepEqual(received, [
      { type: 'error', error: 'Run unavailable.', errorCode: 'stream_not_resumable' },
      { type: 'end' },
    ])
  } finally {
    unsubscribe()
    globalThis.fetch = originalFetch
  }
})

test('workspace chat reconnects after missing headers, then allows a quiet response body', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const originalFetch = globalThis.fetch
  const requests: { body: Record<string, unknown>; signal: AbortSignal }[] = []
  const events: unknown[] = []
  const unsubscribe = onWorkspaceTurn(({ event }) => events.push(event))
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve))
  let body: ReadableStreamDefaultController<Uint8Array> | undefined

  globalThis.fetch = (async (_input, init) => {
    const signal = init?.signal

    assert.ok(signal)
    requests.push({ signal, body: JSON.parse(String(init?.body)) })
    if (requests.length < 3) {
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    }

    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          body = controller
          signal.addEventListener('abort', () => controller.error(signal.reason), { once: true })
        },
      }),
    )
  }) as typeof fetch

  const running = startWorkspaceTurn({
    streamId: 'run-delayed-headers',
    sessionId: 'session-1',
    messages: [{ role: 'user', content: 'Run this once.' }],
  })

  try {
    t.mock.timers.tick(4_999)
    assert.equal(requests[0]?.signal.aborted, false)
    t.mock.timers.tick(1)
    await settle()
    assert.equal(requests[0]?.signal.reason, 'headers-timeout')
    t.mock.timers.tick(500)
    await settle()

    t.mock.timers.tick(7_999)
    assert.equal(requests[1]?.signal.aborted, false)
    t.mock.timers.tick(1)
    await settle()
    assert.equal(requests[1]?.signal.reason, 'headers-timeout')
    t.mock.timers.tick(1_000)
    await settle()

    t.mock.timers.tick(30_000)
    assert.equal(requests[2]?.signal.aborted, false)
    assert.equal(requests.length, 3)
    assert.deepEqual(
      requests.slice(1).map((request) => request.body),
      [
        {
          id: 'session-1',
          streamId: 'run-delayed-headers',
          messages: [],
          resume: true,
          resumeFrom: 0,
        },
        {
          id: 'session-1',
          streamId: 'run-delayed-headers',
          messages: [],
          resume: true,
          resumeFrom: 0,
        },
      ],
    )
    assert.ok(body)
    body.enqueue(new TextEncoder().encode('data: {"type":"atlas-turn-complete"}\n\n'))
    body.close()
    await running
    assert.deepEqual(events, [
      { type: 'sse', data: { type: 'atlas-turn-complete' } },
      { type: 'end' },
    ])
  } finally {
    stopWorkspaceTurnReaders()
    await running
    unsubscribe()
    globalThis.fetch = originalFetch
  }
})

test('workspace chat rebases a rejected transcript window once with the same message and stream', async () => {
  const originalFetch = globalThis.fetch
  const history = [
    { id: 'earlier', role: 'user' },
    { id: 'response', role: 'assistant' },
  ]
  const message = { id: 'new-message', role: 'user', content: 'Check the release notes.' }

  try {
    for (const storedMessageCount of [4, undefined]) {
      const requests: Record<string, unknown>[] = []
      const events: unknown[] = []
      const unsubscribe = onWorkspaceTurn(({ event }) => events.push(event))

      globalThis.fetch = (async (_input, init) => {
        requests.push(JSON.parse(String(init?.body)))
        if (requests.length === 1 || storedMessageCount === undefined) {
          return Response.json(
            {
              error: {
                code: 'transcript_out_of_sync',
                message: 'Transcript window rejected.',
                details: storedMessageCount === undefined ? undefined : { storedMessageCount },
              },
            },
            { status: 409 },
          )
        }

        return new Response(
          'data: {"type":"atlas-turn-complete"}\n\ndata: {"type":"atlas-stream-done"}\n\n',
        )
      }) as typeof fetch

      try {
        await startWorkspaceTurn({
          sessionId: 'session-rebase',
          streamId: 'stream-rebase',
          messages: [...history, message],
          baseIndex: 5,
        })
        assert.deepEqual(
          requests.map(({ baseIndex }) => baseIndex),
          [7, storedMessageCount],
        )
        assert.deepEqual(
          requests.map(({ messages }) => messages),
          [[message], [message]],
        )
        assert.deepEqual(
          requests.map(({ streamId }) => streamId),
          ['stream-rebase', 'stream-rebase'],
        )
        assert.deepEqual(
          events,
          storedMessageCount === undefined
            ? [
                {
                  type: 'error',
                  errorCode: 'transcript_out_of_sync',
                  error: 'Transcript window rejected.',
                },
                { type: 'end' },
              ]
            : [{ type: 'sse', data: { type: 'atlas-turn-complete' } }, { type: 'end' }],
        )
      } finally {
        unsubscribe()
      }
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('workspace chat delivers live approval and completion frames in the renderer envelope', async () => {
  const approval = {
    type: 'tool-approval-request',
    toolCallId: 'tool-1',
    approvalId: 'openab:wait-1',
  }
  const complete = { type: 'atlas-turn-complete' }
  const frames = [approval, complete, { type: 'atlas-stream-done' }]

  const originalFetch = globalThis.fetch

  globalThis.fetch = (async () =>
    new Response(
      frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(''),
    )) as typeof fetch
  const events: unknown[] = []
  const unsubscribe = onWorkspaceTurn(({ event }) => events.push(event))

  try {
    await startWorkspaceTurn({ streamId: 'stream-1', sessionId: 'session-1', messages: [] })
    assert.deepEqual(events, [
      { type: 'sse', data: approval },
      { type: 'sse', data: complete },
      { type: 'end' },
    ])
  } finally {
    unsubscribe()
    globalThis.fetch = originalFetch
  }
})

test('workspace chat reconciles a disconnected preparation and polls the same original prompt', async () => {
  const original = globalThis.fetch
  const calls: Record<string, unknown>[] = []
  const events: unknown[] = []
  const messages = [
    { id: 'first-prompt', role: 'user', parts: [{ type: 'text', text: 'Prepare project' }] },
  ]

  globalThis.fetch = (async (_input, init) => {
    calls.push(JSON.parse(String(init?.body)))
    if (calls.length === 1) throw new TypeError('Connection lost after preparation started')
    if (calls.length <= 3) return Response.json({ status: 'preparing' }, { status: 202 })

    return new Response(
      'data: {"type":"atlas-turn-complete"}\n\ndata: {"type":"atlas-stream-done"}\n\n',
    )
  }) as typeof fetch
  const unsubscribe = onWorkspaceTurn(({ event }) => events.push(event))

  try {
    await startWorkspaceTurn({
      sessionId: 'project-task',
      streamId: 'prepare-stream',
      teamId: 'team',
      messages,
    })
    assert.deepEqual(
      calls.map((call) => call.streamId),
      Array(4).fill('prepare-stream'),
    )
    assert.equal(calls[1]?.resume, true)
    assert.deepEqual(calls[1]?.messages, [])
    assert.deepEqual(calls[2]?.messages, messages)
    assert.deepEqual(calls[3]?.messages, messages)
    assert.deepEqual(events, [
      { type: 'sse', data: { type: 'atlas-turn-complete' } },
      { type: 'end' },
    ])
  } finally {
    unsubscribe()
    globalThis.fetch = original
  }
})

test('a dropped plan send is posted again unchanged, and any other only reattaches', async () => {
  const originalFetch = globalThis.fetch
  const managedOffer = { connectionId: 'plan', revision: 1, version: 'v1' }

  try {
    for (const offer of [managedOffer, undefined]) {
      const bodies: Record<string, unknown>[] = []
      const events: unknown[] = []

      globalThis.fetch = (async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)))
        if (bodies.length === 1) throw new Error('Fixture connection dropped')

        return Response.json({ status: 'queued' }, { status: 202 })
      }) as typeof fetch
      const stop = onWorkspaceTurn(({ event }) => events.push(event))

      await startWorkspaceTurn({
        streamId: 'plan-stream',
        sessionId: 'plan-task',
        teamId: 'team',
        messages: [{ id: 'm1', role: 'user', parts: [] }],
        ...(offer && { managedOffer: offer }),
      })
      stop()
      assert.equal(bodies.length, 2)
      if (offer) assert.deepEqual(bodies[1], bodies[0])
      else assert.equal(bodies[1].resume, true)
      assert.equal((events[0] as { type: string }).type, 'queued')
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})
