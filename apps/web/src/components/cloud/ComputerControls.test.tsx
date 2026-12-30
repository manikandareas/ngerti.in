import { afterEach, beforeEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { CloudSummary } from '../../api/cloud'
import type { CloudOperation } from '../../api/cloud-operation'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'

const dom = new Window({ url: 'http://localhost/' })

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  CustomEvent: dom.CustomEvent,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Sent = { path: string; body: unknown; key: string }
let sent: Sent[]
let answer: () => Response | Promise<Response>

mock.module('../../hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ id: 'user', cloudEnabled: true }),
}))
mock.module('../../workspace-request', () => ({
  request: () => Promise.resolve(summary),
  withQuery: (path: string) => path,
  workspaceError: () => new Error('refused'),
  workspaceFetch: (
    path: string,
    _method: string,
    body: unknown,
    _signal: AbortSignal,
    headers: Record<string, string>,
  ) => {
    sent.push({ path, body, key: headers['Idempotency-Key'] ?? '' })

    return Promise.resolve().then(answer)
  },
}))
mock.module('../runtime/Scenery', () => ({ Scenery: () => null }))
mock.module('../Modal', () => ({
  Modal: ({ title, children, footer }: Record<'title' | 'children' | 'footer', ReactNode>) => (
    <div role="dialog">
      {title}
      {children}
      {footer}
    </div>
  ),
}))

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { ComputerControls } = await import('./ComputerControls')
const { recovery } = await import('./format')
const { OperationRow, SessionOperations } = await import('./CloudOperation')
const { Balance } = await import('./PlanSections')

const base = {
  revision: 3,
  asOf: '2026-01-01T00:01:00Z',
  actions: { provision: false },
  computer: null,
  meters: [{ unit: 'computer_seconds', available: 3600 }],
  routines: [{ id: 'r', enabled: true }],
  activeRun: null,
} as unknown as CloudSummary
const operation: CloudOperation = {
  id: 'op/1',
  state: 'preparing',
  source: 'chat',
  sessionId: 'channel',
  ref: 'NG-1',
  createdAt: '2026-01-01T00:00:00Z',
  deadline: '2026-01-01T00:10:00Z',
  notify: false,
  reason: null,
  canCancel: true,
}
const computer = (patch: object) =>
  ({ id: 'box', state: 'running', generation: 7, retentionUntil: null, ...patch }) as NonNullable<
    CloudSummary['computer']
  >

let summary: CloudSummary
let root: Root
let box: ReturnType<typeof dom.document.createElement>
let client: InstanceType<typeof QueryClient>

const draw = (node: ReactNode) =>
  act(() => root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>))
const controls = () => draw(<ComputerControls teamId="team" summary={summary} team="Team" />)
const buttons = (text: string) =>
  [...box.querySelectorAll('button')].filter((button) => button.textContent === text)

async function press(text: string) {
  const button = buttons(text).at(-1)

  if (!button) throw new Error(`Missing ${text}`)
  await act(async () => {
    button.click()
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
}

beforeEach(() => {
  sent = []
  answer = () => Response.json({ id: 'x', revision: 3 })
  summary = base
  client = new QueryClient()
  box = dom.document.createElement('div')
  dom.document.body.append(box)
  root = createRoot(box as unknown as HTMLElement)
})
afterEach(async () => {
  await act(() => root.unmount())
  box.remove()
  client.clear()
})

test('the accessible balance reports the available and included amounts in credits', async () => {
  const value = {
    included: 350_000_000,
    posted: 350_000_000,
    spent: 0,
    held: 5_000_000,
    available: 345_000_000,
    threshold: null,
  }

  await draw(<Balance value={{ ...value, unit: 'ai_nano_usd' }} />)
  const meter = box.querySelector('[role="meter"]')

  expect(meter?.getAttribute('aria-valuemax')).toBe('35')
  expect(meter?.getAttribute('aria-valuenow')).toBe('34.5')
  expect(meter?.getAttribute('aria-valuetext')).toBe('34.5 credits')
})

test('nothing is offered unless the server allows it', async () => {
  await controls()
  expect(box.textContent).toBe('')
  summary = { ...base, computer: computer({ state: 'paused', canResume: true }) }
  await controls()
  expect(box.querySelectorAll('button')).toHaveLength(0)
})

test('a start explains the charge first and sends once', async () => {
  summary = { ...base, actions: { ...base.actions, provision: true } }
  await controls()
  await press('Start Computer')
  expect(sent).toHaveLength(0)
  expect(box.textContent).toContain('It counts while awake, even when idle')
  await press('Start Computer')
  expect(sent).toMatchObject([
    { path: '/teams/team/cloud/starts', body: { source: 'manual', revision: 3 } },
  ])
  expect(box.querySelector('[role=dialog]')).toBeNull()
})

test('a resume names the Computer, and a lost answer is retried under the same key', async () => {
  summary = {
    ...base,
    actions: { ...base.actions, provision: true },
    computer: computer({ state: 'paused', canResume: true }),
  }
  await controls()
  await press('Resume Computer')
  answer = () => Promise.reject(new Error('offline'))
  await press('Resume Computer')
  expect(box.querySelector('[role=alert]')).not.toBeNull()
  await press('Cancel')
  await press('Resume Computer')
  answer = () => Response.json({ id: 'x', revision: 3 })
  await press('Resume Computer')
  expect(sent).toHaveLength(2)
  expect(sent[0]?.body).toEqual({
    source: 'manual',
    revision: 3,
    allocationId: 'box',
    generation: 7,
  })
  expect(sent[1]).toEqual(sent[0] as Sent)
})

test('a pause shows its impact and stops applying to another generation', async () => {
  summary = { ...base, computer: computer({ canPause: true }), operations: [operation] }
  await controls()
  await press('Pause now')
  expect(box.textContent).toContain('active or waiting work')
  expect(box.textContent).toContain('Routines stay on')
  summary = { ...summary, computer: computer({ canPause: true, generation: 8 }) }
  await controls()
  expect(buttons('Pause now').at(-1)?.disabled).toBe(true)
  await press('Cancel')
  await press('Pause now')
  await press('Pause now')
  expect(sent).toMatchObject([
    { path: '/teams/team/cloud/computers/box/pause', body: { generation: 8, confirm: true } },
  ])
})

test('a request can be canceled and asks to notify after 30 seconds', async () => {
  const row = (patch: Partial<CloudOperation>, asOf = base.asOf) =>
    draw(<OperationRow teamId="team" operation={{ ...operation, ...patch }} asOf={asOf} />)

  await row({}, operation.createdAt)
  expect(buttons('Notify me when ready')).toHaveLength(0)
  await row({})
  await press('Notify me when ready')
  await press('Cancel request')
  expect(sent).toMatchObject([
    { path: '/teams/team/cloud/operations/op%2F1/notify', body: {} },
    { path: '/teams/team/cloud/operations/op%2F1/cancel', body: {} },
  ])
  await row({ notify: true, state: 'cancel_requested', canCancel: false })
  expect(box.textContent).toContain('Waiting for confirmation')
  expect(buttons('Cancel request')).toHaveLength(0)
})

test('a chat refreshes its queue without showing request cards', async () => {
  summary = {
    ...base,
    operations: [operation, { ...operation, id: 'other', sessionId: 'private', ref: 'NG-2' }],
  }
  const changes: unknown[] = []

  dom.addEventListener(
    'ngertiin:queue-change',
    (event) => changes.push('detail' in event ? event.detail : null),
    { once: true },
  )
  await draw(<SessionOperations teamId="team" chatId="channel" taskId="bot" />)
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)))
  expect(changes).toEqual(['bot'])
  expect(box.textContent).toBe('')
})

test.each([true, false])('a message to a paused Computer, with starts allowed: %s', (provision) => {
  const issue = recovery(
    {
      ...base,
      seat: 'active',
      capabilities: { ...base.capabilities, aiFunded: true },
      actions: { ...base.actions, managedAI: true, provision },
      computer: computer({ state: 'paused' }),
      offer: null,
    },
    true,
  )

  expect(issue === undefined).toBe(provision)
})

test('switching back to finite usage excludes Unlimited charges from the progress bar', async () => {
  await draw(
    <Balance
      value={{
        unit: 'computer_seconds',
        included: 36100,
        posted: 100,
        spent: 36000,
        unlimitedSpent: 36000,
        held: 0,
        available: 100,
        threshold: null,
      }}
    />,
  )
  const meter = box.querySelector('[role="meter"]')

  expect(meter?.getAttribute('aria-valuemax')).toBe('100')
  expect(meter?.getAttribute('aria-valuenow')).toBe('100')
  expect(box.querySelector('[role="status"]')).toBeNull()
})

test('unlimited usage keeps settled and held amounts without a false exhaustion warning', async () => {
  for (const unit of ['ai_nano_usd', 'computer_seconds'] as const) {
    await draw(
      <Balance
        value={{
          unit,
          included: 60,
          posted: 5,
          spent: 55,
          held: 5,
          available: 0,
          threshold: null,
          unlimited: true,
        }}
      />,
    )
    expect(box.textContent).toContain('Unlimited')
    expect(box.textContent).toContain('on hold')
    expect(box.querySelector('[role="meter"]')).toBeNull()
    expect(box.querySelector('[role="status"]')).toBeNull()
  }
})
