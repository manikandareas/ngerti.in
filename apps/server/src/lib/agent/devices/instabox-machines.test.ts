import { describe, expect, test } from 'bun:test'

import { killMachine, lastPausedBy, listMachines } from './instabox-machines'

test('a delete confirms only the selected machine, never the subsequent operation poll', async () => {
  const seen: { path: string; method: string; confirmation: string | null }[] = []
  const send = Object.assign(
    async (...[input, init]: Parameters<typeof fetch>) => {
      const url = new URL(input instanceof Request ? input.url : input)
      const headers = new Headers(init?.headers)

      expect(url.origin).toBe('https://instabox.test')
      expect(headers.get('X-API-Key')).toBe('selected-account')
      seen.push({
        path: url.pathname,
        method: init?.method ?? 'GET',
        confirmation: headers.get('X-Confirm-Delete'),
      })
      if (init?.method === 'DELETE') expect(headers.get('Idempotency-Key')).toBeTruthy()

      return Response.json({
        id: 'op_1',
        machineId: 'm_1',
        type: 'delete',
        state: init?.method === 'DELETE' ? 'running' : 'succeeded',
      })
    },
    { preconnect: fetch.preconnect },
  )

  await killMachine(
    {
      apiKey: 'selected-account',
      apiUrl: 'https://instabox.test',
      fetch: send,
      pollIntervalMs: 1,
    },
    'm_1',
  )
  expect(seen).toEqual([
    { path: '/v1/machines/m_1', method: 'DELETE', confirmation: 'm_1' },
    { path: '/v1/operations/op_1', method: 'GET', confirmation: null },
  ])
})

test('lost-order cleanup ignores machines with missing or unrelated metadata', async () => {
  const send = Object.assign(
    async () =>
      Response.json({
        machines: [
          { id: 'm_1', metadata: { deviceId: 'ours', teamId: 'team' } },
          { id: 'm_2', metadata: { deviceId: 'elsewhere' } },
          { id: 'm_3' },
        ],
      }),
    { preconnect: fetch.preconnect },
  )
  const matches = await listMachines(
    { apiKey: 'k', apiUrl: 'https://instabox.test', fetch: send },
    { deviceId: 'ours' },
  )

  expect(matches.map((item) => item.sandboxId)).toEqual(['m_1'])
})

/** A connection whose instabox answers the machine's operation log with these operations. */
const answering = (operations: unknown[], seen: string[] = []) => ({
  apiKey: 'k',
  apiUrl: 'https://instabox.test',
  fetch: ((url: string) => {
    seen.push(url)

    return Promise.resolve(Response.json({ machineId: 'm1', state: 'suspended', operations }))
  }) as typeof fetch,
})

const op = (type: string, trigger?: string, state = 'succeeded') => ({
  type,
  state,
  ...(trigger ? { trigger } : {}),
})

describe("the reason instabox gives for a machine's last pause", () => {
  test('is the trigger of a pause instabox started itself', async () => {
    const seen: string[] = []

    expect(
      await lastPausedBy(answering([op('resume'), op('suspend', 'memory_pressure')], seen), 'm1'),
    ).toBe('memory_pressure')
    expect(seen).toEqual(['https://instabox.test/v1/machines/m1/logs?tail=1'])
  })

  test('is absent when a client asked for the pause', async () => {
    expect(await lastPausedBy(answering([op('suspend')]), 'm1')).toBeUndefined()
  })

  test('is absent once the machine was resumed since', async () => {
    expect(
      await lastPausedBy(answering([op('suspend', 'memory_pressure'), op('resume')]), 'm1'),
    ).toBeUndefined()
  })

  test('is absent for a pause that failed', async () => {
    expect(
      await lastPausedBy(answering([op('suspend', 'memory_pressure', 'failed')]), 'm1'),
    ).toBeUndefined()
  })
})
