import { afterEach, beforeEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, StrictMode, useEffect } from 'react'

import { OPEN_COMPUTERS } from '../../views/onboarding/setup/agentSetupStore'

import type { ComposerProps } from '../agent/panel/composerProps'
import type { Root } from 'react-dom/client'

const dom = new Window({ url: 'http://localhost/' })
let online = true

Object.defineProperty(dom.navigator, 'onLine', { configurable: true, get: () => online })
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  CustomEvent: dom.CustomEvent,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const selection = { revision: 1, connectionId: 'managed', version: 'v1', selectionId: 'selection' }
const summary = (accepted = false) => ({
  revision: 1,
  teamName: 'Team',
  asOf: '2026-01-01T00:00:00Z',
  seat: 'active',
  capabilities: { aiFunded: true },
  actions: { managedAI: true },
  computer: { state: 'ready' },
  meters: [{ unit: 'computer_seconds', available: 60 }],
  offer: { ...selection, accepted, runtimeId: 'pi' },
  activeRun: null as { sessionId: string; cutoff: string } | null,
})
const query = {
  enabled: true,
  data: summary(),
  isError: false,
  isFetching: false,
  refetch: mock(() => Promise.resolve()),
}

type Decision = { close: () => void; onAccepted: () => void }
let decision: Decision | undefined

mock.module('../../api/cloud', () => ({ useCloud: () => query }))
mock.module('./CloudOperation', () => ({ SessionOperations: () => null }))
mock.module('./CloudNotice', () => ({
  CloudNotice: (props: Decision) => {
    useEffect(() => {
      decision = props

      return () => {
        decision = undefined
      }
    })

    return null
  },
}))
const { createRoot } = await import('react-dom/client')
const { useCloudComposer } = await import('./useCloudComposer')
const { publishRuntimeStates } = await import('../../lib/agentRuntimeStates')

let root: Root
let box: ReturnType<typeof dom.document.createElement>
let props: ComposerProps
let draft: string
let paths: string[]

function submit() {
  const button = box.querySelector<HTMLButtonElement>('[data-submit]')

  if (!button) throw new Error('Missing submit control')
  button.click()
}
const deliver = mock(() => true)

function Harness(input: ComposerProps) {
  const cloud = useCloudComposer(input)

  const send = () => {
    if (!cloud.issue && draft && cloud.send(draft, paths)) draft = ''
  }

  useEffect(() => cloud.afterDecision(send))

  return (
    <>
      {cloud.note}
      {cloud.usage}
      <button data-submit onClick={send}>
        Send
      </button>
    </>
  )
}

const draw = (patch: Partial<ComposerProps> = {}) =>
  act(() => {
    props = { ...props, ...patch }
    root.render(
      <StrictMode>
        <Harness {...props} />
      </StrictMode>,
    )
  })

function accept(response = summary(true), notice = decision) {
  if (!notice) throw new Error('Expected a consent prompt')

  return act(() => {
    query.data = response
    notice.close()
    notice.onAccepted()
  })
}

beforeEach(async () => {
  deliver.mockClear()
  draft = 'hello'
  paths = []
  online = true
  Object.assign(query, { enabled: true, data: summary(), isFetching: false })
  props = {
    onSend: deliver,
    onStop: mock(),
    draftKey: 'a',
    mentionScope: { teamId: 'team', sessionId: 'dm' },
    managedOffer: selection,
  }
  box = dom.document.createElement('div')
  dom.document.body.append(box)
  root = createRoot(box as unknown as HTMLElement)
  await draw()
  await act(() => submit())
  expect(decision).toBeDefined()
  expect(deliver).not.toHaveBeenCalled()
})
afterEach(async () => {
  await act(() => root.unmount())
  box.remove()
})

test('an accepted message sends once after a delayed usage refresh, even in StrictMode', async () => {
  query.isFetching = true
  await accept(summary(false))
  expect(deliver).not.toHaveBeenCalled()
  query.isFetching = false
  query.data = summary(true)
  await draw()
  await draw()
  expect(deliver).toHaveBeenCalledTimes(1)
  expect(draft).toBe('')
})

test.each(['text', 'file'])('a changed %s needs a new send', async (change) => {
  if (change === 'text') draft = 'other'
  else paths = ['other.csv']
  await accept()
  expect(deliver).not.toHaveBeenCalled()
  expect(draft).toBeTruthy()
  await act(() => submit())
  expect(deliver).toHaveBeenCalledTimes(1)
})

test.each([
  ['draft', { draftKey: 'b' }],
  ['selection', { managedOffer: { ...selection, selectionId: 'another' } }],
  ['account', { managedOffer: undefined }],
])('a switch of %s discards an in-flight approval', async (_, patch) => {
  const notice = decision
  const initial = props

  await draw(patch as Partial<ComposerProps>)
  expect(decision).toBeUndefined()
  await accept(summary(true), notice)
  await draw(initial)
  expect(deliver).not.toHaveBeenCalled()
})

test('a different payer revision cancels the send', async () => {
  await accept({ ...summary(true), revision: 2 })
  expect(deliver).not.toHaveBeenCalled()
})

test('disconnect cancels automatic submission even if the decision arrives after reconnect', async () => {
  const notice = decision

  online = false
  await act(() => {
    dom.dispatchEvent(new dom.Event('offline'))
  })
  expect(decision).toBeUndefined()
  online = true
  await act(() => {
    dom.dispatchEvent(new dom.Event('online'))
  })
  await accept(summary(true), notice)
  expect(deliver).not.toHaveBeenCalled()
  expect(draft).toBe('hello')
})

test('a dismissed prompt leaves the draft intact and a personal account can still send', async () => {
  await act(() => decision?.close())
  query.enabled = false
  await draw({ managedOffer: undefined })
  expect(deliver).not.toHaveBeenCalled()
  await act(() => submit())
  expect(deliver).toHaveBeenCalledTimes(1)
})

test('only the active managed session shows the warning at five minutes', async () => {
  const run = { sessionId: 'bot', cutoff: '2026-01-01T00:04:30Z' }

  query.data = { ...summary(true), activeRun: run }
  const runtimeControl = { sessionId: 'bot', value: { id: 'pi', connectionId: 'managed' } }

  await draw({
    managedOffer: undefined,
    runtimeControl: runtimeControl as ComposerProps['runtimeControl'],
  })
  expect(box.textContent).not.toContain('minutes left')
  await act(() => publishRuntimeStates([['bot', { state: 'active' }]]))
  expect(box.textContent).toContain('5 minutes left')
  for (const change of [{ sessionId: 'other' }, { cutoff: '2026-01-01T00:05:01Z' }]) {
    query.data.activeRun = { ...run, ...change }
    await draw()
    expect(box.textContent).not.toContain('minutes left')
  }
})

test('V17: the usage dialog identifies the payer and exposes the available balances', async () => {
  query.data = summary(true)
  query.data.meters.push({ unit: 'ai_nano_usd', available: 345000000 })
  await draw()
  const trigger = box.querySelector<HTMLButtonElement>('[aria-label="Ngertiin AI"]')

  await act(() => trigger!.click())
  const dialog = dom.document.querySelector('[data-slot="popover-content"]')
  const description = dialog?.getAttribute('aria-describedby')

  expect(dialog?.getAttribute('role')).toBe('dialog')
  expect(dom.document.getElementById(description!)?.textContent).toBe('Paid by Team')
  expect(dialog?.textContent).toContain('34.5')
  expect(dialog?.textContent).toContain('1m')
  const limits = [...dialog!.querySelectorAll('button')].find(
    (b) => b.textContent === 'View limits',
  )
  const opened = mock()

  window.addEventListener(OPEN_COMPUTERS, opened, { once: true })
  await act(() => limits!.click())
  expect(opened).toHaveBeenCalledWith(expect.objectContaining({ detail: 'plan' }))
})

test('usage details stay collapsed and low credits appear at 80% spent', async () => {
  const ai = { unit: 'ai_nano_usd', included: 100000000, spent: 79000000, available: 21000000 }

  query.data = summary(true)
  query.data.meters.push(ai)
  await draw()
  expect(box.querySelector('[aria-label="Ngertiin AI"]')).not.toBeNull()
  expect(box.textContent).not.toContain('Paid by')
  expect(box.textContent).not.toContain('AI credits left')
  ai.spent = 80000000
  ai.available = 20000000
  await draw()
  expect(box.textContent).toContain('AI credits left · 2')
})
