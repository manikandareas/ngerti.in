import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger } from '../../api/agent-trigger-types'

const posted: Record<string, unknown>[] = []
let available = 0
let unlimited = false
let periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString()
let payer: string | null = null
let cloudRuntimeId: string | undefined

mock.module('../../api/cloud', () => ({
  useCloud: () => ({
    enabled: true,
    isError: false,
    data: {
      teamName: 'Acme Team',
      payer,
      period: { end: periodEnd },
      computer: { state: 'paused', ...(cloudRuntimeId ? { runtimeId: cloudRuntimeId } : {}) },
      meters: [{ unit: 'computer_seconds', available, unlimited }],
      offer: null,
    },
  }),
}))
mock.module('../ui/toast', () => ({ toast: { apiError: mock() } }))
mock.module('../../api/proactive', () => ({ useProactiveSettings: () => ({}) }))
mock.module('../../workspace-client', () => ({ usesWorkspaceClient: true }))
mock.module('../agent/summary/useRoutineList', () => ({
  useRoutineList: () => ({ triggers: [], loaded: true, add: () => Promise.resolve() }),
}))
mock.module('../../workspace-request', () => ({
  request: (_path: string, _method: string, body: Record<string, unknown>) => {
    posted.push(body)

    return Promise.resolve({ id: 'new' })
  },
}))

function mountDom() {
  const dom = new Window()
  const globals = {
    window: dom,
    navigator: dom.navigator,
    document: dom.document,
    FormData: dom.FormData,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const host = dom.document.createElement('div')

  dom.document.body.append(host)

  return host
}

test('a shortage offers an explicit paused save and never chooses it', async () => {
  available = 0
  payer = null
  cloudRuntimeId = 'local_u1_clouddev'
  periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString()
  const host = mountDom()
  const { createRoot } = await import('react-dom/client')
  const { RoutineForm } = await import('../agent/summary/RoutineForm')
  const { useSummaryRoutines } = await import('../agent/summary/useSummaryRoutines')

  let runtimeId = cloudRuntimeId

  function Probe() {
    const routines = useSummaryRoutines({
      teamId: 't',
      sessionId: 's',
      runtimeId,
      canCreateHeartbeat: true,
      isPersonalLocalComputer: true,
    })

    return createElement(RoutineForm, { routines })
  }
  const root = createRoot(host as unknown as HTMLElement)
  const render = () =>
    act(() =>
      root.render(
        createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Probe)),
      ),
    )
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find((item) => item.textContent === name)
  const click = (name: string) =>
    act(async () => {
      button(name)?.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  const fill = () => {
    for (const field of host.querySelectorAll<HTMLInputElement>('[name=name], [name=instructions]'))
      field.value = 'Check'
  }

  await render()
  await click('New heartbeat')
  assert.equal(host.querySelectorAll('time').length, 3)
  assert.doesNotMatch(host.textContent, /Runs on this laptop/)
  runtimeId = 'local_u1_laptop'
  await render()
  assert.match(host.textContent, /Runs on this laptop/)
  assert.doesNotMatch(host.textContent, /Computer time estimate|Save paused/)
  runtimeId = 'local_u1_clouddev'
  await render()
  assert.match(host.textContent, /Up to 2,8\d\d runs/)
  assert.match(host.textContent, /This may need more Computer time than you have/)
  unlimited = true
  await render()
  assert.match(host.textContent, /Unlimited/)
  assert.doesNotMatch(
    host.textContent,
    /This may need more Computer time than you have|Save paused/,
  )
  unlimited = false
  await render()
  // Enter submits with the first submit button, which must stay the ordinary save.
  assert.equal(host.querySelector('[type=submit]')?.textContent, 'Create heartbeat')
  fill()
  await click('Save paused')
  assert.equal(posted.at(-1)?.enabled, false)

  await click('New heartbeat')
  fill()
  await click('Create heartbeat')
  assert.equal(posted.at(-1)?.enabled, true)

  available = 40 * 86_400
  await click('New heartbeat')
  assert.equal(button('Save paused'), undefined)
  await act(() => root.unmount())
})

test('payer, private runtime guard, disabled resume, invalid once and webhook UI stay accurate', async () => {
  available = 1000
  payer = 'org_1'
  cloudRuntimeId = 'local_u1_clouddev'
  periodEnd = new Date(Date.now() + 7 * 86_400_000).toISOString()
  const host = mountDom()
  const { createRoot } = await import('react-dom/client')
  const { ResumeImpact, RoutineImpact, TriggerImpact } = await import('./RoutineImpact')
  const { useRoutineImpact } = await import('./useRoutineImpact')
  const root = createRoot(host as unknown as HTMLElement)
  const client = new QueryClient()
  const { queryKeys } = await import('../../lib/query/keys')

  client.setQueryData(queryKeys.agentSessions('t'), [
    { sessionId: 'mac', runtimeId: 'local_u1_mac' },
    { sessionId: 'plan', runtimeId: cloudRuntimeId },
  ])
  const show = (node: ReturnType<typeof createElement>) =>
    act(() => root.render(createElement(QueryClientProvider, { client }, node)))
  const disabledCron = {
    id: '1',
    name: 'Morning',
    triggerType: 'cron',
    cronExpression: '0 9 * * *',
    timeZone: 'America/New_York',
    enabled: false,
    canManage: true,
  } as AgentTrigger

  // Disabled manageable Routine renders payer line and 3 upcoming times.
  await show(createElement(ResumeImpact, { teamId: 't', trigger: disabledCron }))
  assert.match(host.textContent, /Private Computer · Paid by Acme Team/)
  assert.equal(host.querySelectorAll('time').length, 3)

  for (const targetSessionId of ['mac', 'missing', 'plan']) {
    await show(
      createElement(ResumeImpact, {
        teamId: 't',
        trigger: { ...disabledCron, targetSessionId },
      }),
    )
    assert.equal(host.textContent.includes('Computer time estimate'), targetSessionId === 'plan')
  }
  await show(
    createElement(ResumeImpact, { teamId: 't', trigger: disabledCron, runtimeId: 'remote' }),
  )
  assert.equal(host.textContent, '')

  // Enabled or unmanageable Routine hides ResumeImpact.
  await show(
    createElement(ResumeImpact, { teamId: 't', trigger: { ...disabledCron, enabled: true } }),
  )
  assert.equal(host.textContent, '')

  // Routine pinned to another known local device hides the Cloud estimate.
  await show(
    createElement(TriggerImpact, {
      teamId: 't',
      trigger: disabledCron,
      runtimeId: 'local_u1_otherdev',
    }),
  )
  assert.equal(host.textContent, '')

  // Same device keeps the Cloud estimate visible.
  await show(
    createElement(TriggerImpact, {
      teamId: 't',
      trigger: disabledCron,
      runtimeId: 'local_u1_clouddev',
    }),
  )
  assert.match(host.textContent, /Computer time estimate/)

  // Unknown schedule hides TriggerImpact; unfilled one-shot prompts for a valid schedule.
  await show(
    createElement(TriggerImpact, {
      teamId: 't',
      trigger: { ...disabledCron, triggerType: 'unknown' as AgentTrigger['triggerType'] },
    }),
  )
  assert.equal(host.textContent, '')

  function Draft({ schedule }: { schedule: Parameters<typeof useRoutineImpact>[1] }) {
    return createElement(RoutineImpact, { impact: useRoutineImpact('t', schedule) })
  }
  await show(createElement(Draft, { schedule: { kind: 'once', at: Number.NaN } }))
  assert.match(host.textContent, /Enter a valid schedule to see its next runs/)

  // Webhook uses 5m run + 2m idle = 7m (420s); 1000s available covers 2 requests.
  await show(createElement(Draft, { schedule: { kind: 'webhook' } }))
  assert.match(host.textContent, /7m/)
  assert.match(host.textContent, /about 2 separate requests/)

  // Across a fall-back DST change, repeated wall-clock runs render distinct timezone labels.
  await show(
    createElement(RoutineImpact, {
      impact: {
        schedule: { kind: 'cron', expression: '0 * * * *', timeZone: 'America/New_York' },
        plan: {
          runs: [
            new Date('2026-11-01T05:00:00.000Z'),
            new Date('2026-11-01T06:00:00.000Z'),
            new Date('2026-11-01T07:00:00.000Z'),
          ],
          seconds: 1260,
          count: 3,
        },
        available: 3600,
        short: false,
        payer: undefined,
        end: Date.parse('2026-11-01T08:00:00.000Z'),
        minutes: 5,
        setMinutes: mock(),
        now: Date.parse('2026-11-01T04:30:00.000Z'),
      },
    }),
  )
  const labels = [...host.querySelectorAll('time')].map((item) => item.textContent)

  assert.equal(labels.length, 3)
  assert.notEqual(labels[0], labels[1])

  await act(() => root.unmount())
})
