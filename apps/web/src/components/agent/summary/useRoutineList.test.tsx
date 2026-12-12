import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { queryKeys } from '../../../lib/query/keys'

import type { AgentTrigger } from '../../../api/agent-trigger-types'

const routine: AgentTrigger = {
  id: 'check',
  userId: 'owner',
  name: 'Check-in',
  triggerType: 'heartbeat',
  messageTemplate: '',
  enabled: true,
  proactive: { mail: true },
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
}
const requests: string[] = []
const listTriggers = mock(() => Promise.resolve([routine]))
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

mock.module('../../../api.ts', () => ({
  api: { agentListTriggers: listTriggers },
}))
mock.module('../../../i18n', () => ({ t: (key: string) => key }))
mock.module('../../ui/toast', () => ({ toast: { apiError: mock(), success: mock() } }))
mock.module('../../../workspace-request', () => ({
  withQuery: (path: string) => path,
  request: (path: string, method: string, input: { requestId: string }) => {
    assert.equal(path, '/agent/triggers/check/test-fire')
    assert.equal(method, 'POST')
    requests.push(input.requestId)
    if (requests.length === 1) return Promise.reject(new Error('Response lost'))
    listTriggers.mockResolvedValue([
      { ...routine, proactive: { ...routine.proactive, checkState: 'checking' } },
    ])

    return Promise.resolve({})
  },
}))

test('Check now preserves an unanswered request across reopen and starts fresh only after completion', async () => {
  const dom = new Window()
  const globals = {
    window: dom,
    navigator: dom.navigator,
    document: dom.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const previous = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const { useRoutineList } = await import('./useRoutineList')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const queryKey = queryKeys.routineList('team', 'bot')

  client.setQueryData(queryKey, [routine])
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  let panel!: ReturnType<typeof useRoutineList>

  function Probe() {
    panel = useRoutineList('team', 'bot')

    return null
  }
  const open = () =>
    act(() => root.render(createElement(QueryClientProvider, { client }, createElement(Probe))))
  const click = () => {
    const [current] = panel.triggers

    assert.ok(current)

    return panel.checkNow(current)
  }

  try {
    await open()
    await act(async () => {
      await Promise.all([click(), click()])
    })
    await flush()
    assert.equal(requests.length, 1)
    assert.ok(requests[0])
    assert.ok(panel.canRetry(routine.id))
    await act(() => root.render(null))
    await open()
    await flush()
    assert.ok(panel.canRetry(routine.id))
    await act(async () => {
      await click()
    })
    await flush()
    assert.deepEqual(requests, [requests[0], requests[0]])
    assert.equal(panel.triggers[0]?.proactive?.checkState, 'checking')
    await act(async () => {
      await click()
    })
    assert.equal(requests.length, 2)
    listTriggers.mockResolvedValue([
      { ...routine, lastRunAt: '2026-01-01T00:01:00Z', heartbeatOutcome: 'quiet' },
    ])
    await act(() => client.invalidateQueries({ queryKey: queryKeys.routines('team') }))
    await flush()
    assert.equal(panel.triggers[0]?.heartbeatOutcome, 'quiet')
    await act(async () => {
      await click()
    })
    await flush()
    assert.equal(requests.length, 3)
    assert.notEqual(requests[2], requests[0])
  } finally {
    await act(() => root.unmount())
    client.clear()
    await dom.happyDOM.close()
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
