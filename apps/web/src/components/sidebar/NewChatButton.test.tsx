import assert from 'node:assert/strict'

import { afterAll, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { locale } from '../../i18n'
import { newPixelAvatarId } from '../../lib/botAvatars'

import type { RuntimeInstance } from '../../types/runtime'
import type { ReactNode } from 'react'

let account: RuntimeInstance | undefined
let runtime: RuntimeInstance | null = null
const created: unknown[] = []
const groups: unknown[][] = []
const introductions: string[] = []

mock.module('../agent/panel/useNewConversationRuntime', () => ({
  useNewConversationRuntime: () => ({
    newConversationRuntime: runtime,
    newConversationAgent: account,
    newConversationOptions: account ? [account] : undefined,
    runtimeInstancesLoading: false,
    runtimeInstancesError: null,
  }),
}))
let cloudOffer = false
mock.module('../../api/cloud', () => ({
  useCloud: () => ({
    data: cloudOffer ? { offer: { accepted: true } } : undefined,
    isLoading: false,
  }),
  cloudSelection: () => ({ connectionId: 'managed', revision: 1, version: 'v1' }),
  useCloudAction: () => ({}),
}))
mock.module('../../api', () => ({
  api: {
    agentStartBotOnboarding: (botId: string) => {
      introductions.push(botId)

      return Promise.resolve()
    },
    agentCreateBot: (_team: string, bot: unknown) => {
      created.push(bot)

      return Promise.resolve({ sessionId: 'made-bot' })
    },
    agentCreateChannel: (team: string, group?: boolean) => {
      groups.push([team, group])

      return Promise.resolve({ sessionId: 'made-group' })
    },
  },
}))
mock.module('../channels/channelKind', () => ({ markChannel: () => {} }))
// The menu as plain elements, as Modal is below: its items are always rendered.
mock.module('../ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuTrigger: ({ children, ...props }: { children: ReactNode }) =>
    createElement('button', { type: 'button', ...props }, children),
  MenuContent: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuItem: ({ children, onClick }: { children: ReactNode; onClick: () => void }) =>
    createElement('div', { role: 'menuitem', onClick }, children),
}))
mock.module('../../lib/agentAvatarChoices', () => ({ receiveAgentAvatars: () => {} }))
mock.module('../ui/toast', () => ({ toast: { apiError: () => {} } }))
mock.module('../channels/botChannel', () => ({
  createBotChannel: () => Promise.resolve('made-chat'),
}))
mock.module('../channels/BotImportDialog', () => ({
  BotImportDialog: () => createElement('div', { 'data-modal': 'Import Bot' }),
}))
mock.module('../Modal', () => ({
  Modal: ({ children, title }: { children: ReactNode; title: string }) =>
    createElement('div', { 'data-modal': title }, children),
}))
mock.module('../../views/onboarding/setup/LocalAgentsStep', () => ({
  LocalAgentSetupCards: () => createElement('div', null, 'Connect an agent here'),
}))
mock.module('../agent/BotAvatarImage', () => ({ BotAvatarImage: () => createElement('img') }))
const { NewChatButton } = await import('./NewChatButton')

afterAll(() => mock.restore())

async function mountNewChatButton() {
  account = undefined
  runtime = null
  created.length = 0
  groups.length = 0
  introductions.length = 0
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const opened: string[] = []
  const render = (empty = false) =>
    act(() =>
      root.render(
        createElement(NewChatButton, {
          teamId: 'team',
          empty,
          round: !empty,
          onCreated: (id) => opened.push(id),
        }),
      ),
    )
  const click = async (selector: string) =>
    act(() => (container.querySelector(selector) as unknown as HTMLElement).click())
  // "+" opens a menu of New Bot and New Group Chat.
  const pick = async (label: string) => {
    const item = [...container.querySelectorAll('[role="menuitem"]')].find((one) =>
      one.textContent?.includes(label),
    )

    assert.ok(item, label)
    await act(() => item.click())
  }
  const submit = async () =>
    act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
    })
  const close = async () => {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }

  return { dom, container, render, click, pick, submit, opened, close }
}

test('the Bots start page offers import inside the New Bot form', async () => {
  const { container, render, click, pick, close } = await mountNewChatButton()

  try {
    await render(true)
    assert.equal(container.querySelector('button')?.textContent, 'New Bot')
    assert.equal(container.querySelector('[role="menuitem"]'), null)
    await click('button')
    assert.ok(container.querySelector('form')?.textContent?.includes('More'))
    await pick('Import from Grok Bot')
    assert.ok(container.querySelector('[data-modal="Import Bot"]'))
    assert.equal(container.querySelector('form'), null)
    assert.equal(created.length, 0)
  } finally {
    await close()
  }
})

test('connect before creating, preserving the name and avatar when returning to the form', async () => {
  const { dom, container, render, click, pick, submit, opened, close } = await mountNewChatButton()

  try {
    await render()
    assert.deepEqual(
      [...container.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim()),
      ['New Bot', 'New Group Chat'],
    )
    await pick('New Bot')
    const input = container.querySelector('input')!
    const form = container.querySelector('form')!

    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Helper',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await click('[role="radio"]')
    await submit()
    assert.equal(created.length, 0, 'no Bot shell is created before an agent exists')
    assert.ok(container.querySelector('[data-modal="Use your own AI"]'))
    assert.ok(form.closest('[hidden]'))
    const back = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Back',
    )!

    await act(() => back.click())
    assert.equal(container.querySelector('form'), form, 'the draft form remains mounted')
    assert.equal(container.querySelector('input')!.value, 'Helper')
    runtime = {
      id: 'ready-runtime',
      provider: 'codex',
      label: 'Codex',
      kind: 'managed',
      status: 'active',
      createdAt: '',
    }
    await render()
    await submit()
    assert.deepEqual(created, [
      {
        onboarding: true,
        locale,
        title: 'Helper',
        avatar: newPixelAvatarId('01-vermeer-girl'),
        runtimeId: 'ready-runtime',
        agentRuntime: 'codex',
        runtimeLabel: 'Codex',
      },
    ])
    assert.deepEqual(opened, ['made-chat'])
    // New Group Chat makes an empty chat marked as a group and opens it.
    await pick('New Group Chat')
    await act(async () => {})
    assert.deepEqual(groups, [['team', true]])
    assert.deepEqual(opened, ['made-chat', 'made-group'])
    assert.deepEqual(introductions, ['made-bot'])
    runtime = { ...runtime, id: 'local-pi', provider: 'pi', kind: 'local' }
    account = {
      ...runtime,
      id: 'local-pi#key:team',
      label: 'Team account',
      chat: { privateComputer: true, keys: [] },
      apiKeyOf: { connectionId: 'team', scope: 'org', runtimeId: runtime.id },
    }
    await pick('New Bot')
    const next = container.querySelector('input')!

    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        next,
        'Second',
      )
      next.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await submit()
    assert.equal(created.length, 2)
    assert.equal((created[1] as { runtimeId: string }).runtimeId, 'local-pi')
    assert.equal((created[1] as { providerConnectionId: string }).providerConnectionId, 'team')
  } finally {
    await close()
  }
})

test('a Cloud-only user can create a Bot without a paid introduction or a computer setup', async () => {
  const { dom, container, render, pick, submit, opened, close } = await mountNewChatButton()
  cloudOffer = true
  try {
    await render()
    await pick('New Bot')
    assert.ok(container.textContent.includes('Ngertiin AI'))
    const input = container.querySelector('input')!
    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Research',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await submit()
    assert.deepEqual(opened, ['made-chat'])
    assert.deepEqual(introductions, [])
    assert.deepEqual((created[0] as { managedOffer: unknown }).managedOffer, {
      connectionId: 'managed',
      revision: 1,
      version: 'v1',
    })
  } finally {
    cloudOffer = false
    await close()
  }
})
