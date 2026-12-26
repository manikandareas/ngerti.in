import { afterEach, expect, setSystemTime, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

useRedis({ withRedis: async () => null })
const runtime = useFakeRuntimeRequests()
const {
  awaitPreviewDecision,
  findPreviewWaitByRef,
  listPendingPreviewWaits,
  registerPreviewWait,
  resolvePreviewDecision,
} = await import('./decision-waiter')

const address = { userId: 'owner', sessionId: 'bot', waitId: 'wait' }
const register = (expiresAt?: number) =>
  registerPreviewWait({ ...address, kind: 'agent-permission', ref: 'call', expiresAt })
const approve = () => resolvePreviewDecision({ ...address, payload: { decision: 'approved' } })
const now = (time: number) => setSystemTime(new Date(time))

afterEach(() => setSystemTime())

test('the registered deadline wins even when polling starts late on an older runtime', async () => {
  const end = Date.now() + 480_000

  await register(end)
  now(end)
  expect(await findPreviewWaitByRef('agent-permission', 'call')).toBeNull()
  expect(await listPendingPreviewWaits('owner', 'bot')).toEqual([])
  expect(await approve()).toBe(false)
  expect(await awaitPreviewDecision({ ...address, timeoutMs: 480_000 })).toEqual({
    timedOut: true,
    reason: 'timeout',
  })
  expect(runtime.records.size).toBe(0)
})

test('an answer recorded before expiry survives a late poll and a fast runtime clock', async () => {
  const end = Date.now() + 120_000

  await register(end)
  now(end - 1)
  expect(await approve()).toBe(true)
  const decision = runtime.records.get('bot:wait')!.decision!

  decision.resolvedAt = end + 3_600_000
  now(end + 500)
  expect(await awaitPreviewDecision(address)).toMatchObject({
    timedOut: false,
    decision: { payload: { decision: 'approved' }, submittedAt: end - 1 },
  })
})

test('an old runtime cannot return a late server submission as a timely decision', async () => {
  const end = Date.now() + 120_000

  await register(end)
  runtime.records.get('bot:wait')!.decision = {
    payload: { decision: 'approved' },
    submittedAt: end,
    resolvedAt: end - 3_600_000,
  }
  now(end + 500)
  expect(await awaitPreviewDecision(address)).toEqual({ timedOut: true, reason: 'timeout' })
})

test('a waiter without a deadline keeps its own timeout', async () => {
  await register()
  now(Date.now() + 600_000)
  expect(await approve()).toBe(true)
  expect(await awaitPreviewDecision(address)).toMatchObject({ timedOut: false })
})
