import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: string[] = []
let queued = false
const post = { id: 'first', role: 'user', parts: [{ type: 'text', text: 'Draft report' }] }

mock.module('../../api.ts', {
  namedExports: {
    api: {
      agentGetConversation: async (_id: string, _team: string, opts: { tail: number }) => {
        calls.push(opts.tail === 1 ? 'probe' : 'full')

        return {
          messageCount: 1,
          transcriptUpdatedAt: '2026-01-02T00:00:00.000Z',
          title: 'c',
          messages: [],
          ...(queued ? { pendingPostIds: ['op'] } : {}),
          ...(queued && opts.tail !== 1 ? { pendingPosts: [post] } : {}),
        }
      },
      agentListChannelAgents: async () => ({ agents: [] }),
    },
  },
})

// Analytics loads only in the app.
mock.module('../../lib/chatSwitchTiming.ts', { namedExports: { useChatSwitchShown: () => {} } })

const { createQueryClient } = await import('../../lib/query/client.ts')
const { queryKeys } = await import('../../lib/query/keys.ts')
const { channelRetryMs, loadChannel, prefetchChannel, refreshChannel } =
  await import('./useChannel.ts')

test('a refresh from any pane of the channel fetches it all, even with nothing changed', async () => {
  const client = createQueryClient()
  const load = () =>
    client.query({
      queryKey: queryKeys.channel('t', 'c'),
      queryFn: () => loadChannel(client, 't', 'c'),
      staleTime: 0,
    })

  await load()
  assert.deepEqual(calls.splice(0), ['full'], 'a chat with nothing on hand reads it all at once')
  await load()
  assert.deepEqual(calls.splice(0), ['probe'], 'with a copy on hand, only the probe')
  // Another pane posted: its refresh must reach the load every pane shares.
  await refreshChannel(client, 't', 'c')
  await load()
  assert.deepEqual(calls.splice(0), ['full'], 'an explicit refresh skips the redundant probe')
  client.clear()
})

test('a newer transcript hint reads the messages directly and an old hint only probes', async () => {
  const { QueryObserver } = await import('@tanstack/react-query')
  const { applyChange } = await import('./agentChanges.ts')

  for (const newer of [true, false]) {
    const client = createQueryClient()
    const queryKey = queryKeys.channel('t', 'active')

    const options = {
      queryKey,
      queryFn: () => loadChannel(client, 't', 'active'),
      staleTime: Infinity,
    }

    await client.query(options)
    assert.deepEqual(calls.splice(0), ['full'])
    const shown = new QueryObserver(client, options)
    const stop = shown.subscribe(() => {})

    try {
      applyChange(client, {
        teamId: 't',
        sessionId: 'active',
        revision: newer ? '2026-01-03T00:00:00.000Z' : '2026-01-01T00:00:00.000Z',
      })
      await new Promise((resolve) => setImmediate(resolve))
      assert.deepEqual(calls.splice(0), newer ? ['full'] : ['probe'])
    } finally {
      stop()
      client.clear()
    }
  }
})

test('a queued private post survives a probe but disappears once the server withdraws it', async () => {
  const client = createQueryClient()
  const load = () =>
    client.query({
      queryKey: queryKeys.channel('t', 'pending'),
      queryFn: () => loadChannel(client, 't', 'pending'),
      staleTime: 0,
    })

  try {
    queued = true
    const first = await load()

    assert.deepEqual(first.detail.pendingPosts, [post])
    assert.deepEqual((await load()).detail.pendingPosts, [post])
    assert.deepEqual(calls.splice(0), ['full', 'probe'])
    queued = false
    assert.equal((await load()).detail.pendingPosts, undefined)
    assert.deepEqual(calls.splice(0), ['probe', 'full'])
  } finally {
    queued = false
    calls.splice(0)
    client.clear()
  }
})

test('a channel whose first load fails tries again in 8 s, then backs off', () => {
  const failed = (errorUpdateCount: number, dataUpdatedAt = 0, errorUpdatedAt = 0) =>
    channelRetryMs({ status: 'error', errorUpdateCount, dataUpdatedAt, errorUpdatedAt } as never)

  assert.deepEqual(
    [1, 2, 3, 4, 5].map((count) => failed(count)),
    [8_000, 16_000, 32_000, 60_000, 60_000],
  )
  assert.equal(failed(9, 1_000, 2_000), 8_000, 'a channel that just loaded starts short too')
  // Fixed per attempt, so a rerender between attempts never pushes the next one back.
  assert.equal(failed(9, 1_000, 31_000), 30_000)
})

test('a chat whose read failed, one left or deleted, is not prefetched again', async () => {
  const client = createQueryClient()
  const queryKey = queryKeys.channel('t', 'gone')

  await client
    .query({ queryKey, queryFn: () => Promise.reject(new Error('404')), retry: false })
    .catch(() => {})
  calls.splice(0)
  prefetchChannel(client, 't', 'gone')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(calls, [], 'no read for a chat that already failed')
  prefetchChannel(client, 't', 'c')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(calls.splice(0), ['full'], 'one never read is read at once')
  client.clear()
})
