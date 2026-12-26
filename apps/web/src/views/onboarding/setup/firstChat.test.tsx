import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ProactiveSettings } from '../../../api/proactive'

const dom = new Window({ url: 'http://127.0.0.1:8331' })
const globals: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const account = {
  id: 'private-pi#key:work',
  label: 'Research · Team API key',
  provider: 'pi',
  status: 'active',
  apiKeyOf: { runtimeId: 'private-pi', connectionId: 'work', scope: 'org' },
}
let available = [account]
let offer: { connectionId: string; revision: number; version: string } | undefined
const consent = mock((_input: unknown, handlers: { onSuccess: () => void }) => handlers.onSuccess())
mock.module('../../../api/cloud', () => ({ useCloudAction: () => ({ mutate: consent }) }))
const start = mock(async (..._args: unknown[]) => ({ started: true }))

mock.module('./useFirstChatRuntimes', () => ({
  useFirstChatRuntimes: () => ({
    available,
    runtimes: {},
    cloud: {
      data: offer && {
        revision: offer.revision,
        actions: { managedAI: true },
        trial: 'granted',
        meters: [
          { unit: 'ai_nano_usd', available: 1500000000 },
          { unit: 'computer_seconds', available: 216000 },
        ],
        offer: { ...offer, accepted: false, decisionRevision: 0, limits: {} },
      },
    },
    offer,
  }),
}))
mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../../api/proactive', () => ({ startChiefIntroduction: start }))
mock.module('../../../components/agent/panel/useAddAgent', () => ({
  useAddAgent: () => ({ control: {} }),
}))
mock.module('../../../components/agent/panel/useRuntimeModelConfig', () => ({
  useRuntimeModelConfig: () => ({ data: { status: 'unsupported' } }),
}))
mock.module('../../settings/RuntimeLoginDialog', () => ({ RuntimeLoginDialog: () => null }))
mock.module('./Portrait', () => ({ Portrait: () => null }))

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { newChatChoiceKey, saveNewChatChoice } =
  await import('../../../components/agent/panel/newChatChoice')
const { ChiefIntroduction } = await import('../../../components/channels/ChiefIntroduction')
const { CreateFirstBot } = await import('./CreateFirstBot')

function findButton(container: ReturnType<typeof dom.document.createElement>, selector: string) {
  const button = container.querySelector<HTMLButtonElement>(selector)

  if (!button) throw new Error(`Expected button matching ${selector}`)

  return button
}

test('one granted account is preselected and creating the Bot retains both identifiers', async () => {
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)
  const finish = mock()

  try {
    await act(() => root.render(<CreateFirstBot teamId="team" onFinish={finish} />))
    expect(el.textContent).toContain(account.label)
    expect(el.textContent).toContain('Create & start chat')
    expect(finish).not.toHaveBeenCalled()
    await act(() => findButton(el, 'button[type=submit]').click())
    expect(finish).toHaveBeenCalledWith(
      'private-pi',
      expect.objectContaining({ name: 'Mochi' }),
      'work',
    )
  } finally {
    await act(() => root.unmount())
    el.remove()
  }
})

test('reopening and reconnecting a pending Bot do not send anything until Start chat', async () => {
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)
  const settings = {
    chiefRevision: 3,
    setupRuntimeId: 'private-pi',
    setupConnectionId: 'work',
  } as ProactiveSettings
  const client = new QueryClient()
  const render = () =>
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <ChiefIntroduction teamId="team" settings={settings} />
        </QueryClientProvider>,
      ),
    )

  try {
    await render()
    expect(el.textContent).toContain(account.label)
    available = []
    await render()
    expect(el.textContent).not.toContain('Start chat')
    available = [account]
    await render()
    expect(start).not.toHaveBeenCalled()
    await act(() => findButton(el, 'button').click())
    expect(start).toHaveBeenCalledTimes(1)
    expect(start).toHaveBeenCalledWith('team', 3, {
      runtimeId: 'private-pi',
      providerConnectionId: 'work',
      managedOffer: undefined,
      expectedSelectionId: undefined,
    })
  } finally {
    available = [account]
    await act(() => root.unmount())
    el.remove()
  }
})

test('a single private option for the same team grant is suggested without an automatic turn', async () => {
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)
  const client = new QueryClient()
  const settings = { chiefRevision: 4 } as ProactiveSettings
  const count = start.mock.calls.length

  try {
    saveNewChatChoice(newChatChoiceKey('fresh', 'owner'), { runtimeId: 'org-pi#key:work' })
    await act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <ChiefIntroduction teamId="fresh" settings={settings} />
        </QueryClientProvider>,
      ),
    )
    expect(el.textContent).toContain(account.label)
    expect(el.querySelector('button')?.disabled).toBe(false)
    expect(start.mock.calls).toHaveLength(count)
  } finally {
    await act(() => root.unmount())
    el.remove()
  }
})

test('a trial offers an editable first message and sends only after consent', async () => {
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)
  const finish = mock()
  const count = start.mock.calls.length

  try {
    available = []
    offer = { connectionId: 'managed', revision: 4, version: 'notice' }
    await act(() => root.render(<CreateFirstBot teamId="team" onFinish={finish} />))
    expect(el.textContent).toContain('Ngertiin AI')
    expect(el.textContent).toContain('Free trial · 150 credits · 60h Computer')
    expect(el.textContent).toContain('Create & send message')
    const input = el.querySelector('textarea')!
    const edit = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
          input,
          value,
        )
        input.dispatchEvent(new dom.Event('input', { bubbles: true }))
      })
    const submit = findButton(el, 'button[type=submit]')
    const button = (label: string) =>
      [...dom.document.querySelectorAll('button')].find((b) => b.textContent === label)!

    await edit('   ')
    expect(submit.disabled).toBe(true)
    await edit('Plan my day')
    await act(() => submit.click())
    expect(finish).not.toHaveBeenCalled()
    await act(() => button('Cancel').click())
    expect(consent).not.toHaveBeenCalled()
    expect(input.value).toBe('Plan my day')
    await act(() => submit.click())
    await act(() => button('Agree & send').click())
    expect(consent).toHaveBeenCalledTimes(1)
    expect(finish).toHaveBeenCalledTimes(1)
    expect(finish).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ managedOffer: offer, firstMessage: 'Plan my day' }),
    )
    expect(start.mock.calls).toHaveLength(count)
  } finally {
    available = [account]
    offer = undefined
    await act(() => root.unmount())
    el.remove()
  }
})

test('a lone Cloud offer is visible and reversible before the Chief introduction', async () => {
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)
  const client = new QueryClient()
  const count = start.mock.calls.length

  try {
    available = []
    offer = { connectionId: 'managed', revision: 4, version: 'notice' }
    await act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <ChiefIntroduction teamId="cloud" settings={{ chiefRevision: 1 } as ProactiveSettings} />
        </QueryClientProvider>,
      ),
    )
    const choice = findButton(el, 'button[aria-pressed="false"]')
    const submit = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === 'Start chat',
    )

    expect(choice.textContent).toContain('Ngertiin AI')
    expect(submit?.disabled).toBe(true)
    await act(() => choice.click())
    expect(choice.getAttribute('aria-pressed')).toBe('true')
    expect(submit?.disabled).toBe(false)
    await act(() => choice.click())
    expect(submit?.disabled).toBe(true)
    expect(start.mock.calls).toHaveLength(count)
  } finally {
    available = [account]
    offer = undefined
    await act(() => root.unmount())
    el.remove()
  }
})
