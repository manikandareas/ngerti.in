import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const none = () => null
let contentOpen = false

mock.module('../../components/agent/AgentPanel', () => ({ AgentPanel: none }))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [] }),
}))
mock.module('../../components/channels/useLinkedWork', () => ({
  useLinkedWork: () => ({
    work: [
      { sourceId: 'sam', sessionId: 'bot', status: 'working', title: 'Compare plans' },
      { sourceId: 'sam', sessionId: 'second-bot', status: 'done', title: 'Review results' },
      { sourceId: 'other', sessionId: 'unrelated', status: 'done', title: 'Other Bot task' },
    ],
  }),
}))
mock.module('../../components/agent/summary/ChatSummaryPanel', () => ({
  ChatSummaryPanel: ({ open, sessionId }: { open: boolean; sessionId: string }) =>
    open ? createElement('aside', { 'aria-label': 'Task summary' }, sessionId) : null,
}))
mock.module('../../components/agent/summary/useSessionInputRequests', () => ({
  useSessionInputRequests: () => ({ requests: [], loaded: true, failed: false }),
}))
mock.module('../../hooks/useDetailSidebarTransition', () => ({
  useDetailSidebarTransition: (onBack: () => void) => ({
    contentOpen,
    open: true,
    panelRef: { current: null },
    requestClose: onBack,
  }),
}))
mock.module('./CornerSidebarToggle', () => ({
  CornerSidebarToggle: none,
  CORNER_TITLEBAR_CLASS: '',
}))

const dom = new Window()

const neverResponds = () =>
  new Promise<never>(() => {
    /* No live API during the fixture. */
  })

Object.assign(dom, { api: new Proxy({}, { get: () => neverResponds }) })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { BotTaskMode } = await import('./BotTaskMode')
const { WorkspacePaneContext } = await import('./WorkspacePaneContext')
const { setPaneSession, setChatSummaryOpen, isChatSummaryOpen } =
  await import('../../lib/chatSummaryPanel')

test('a Bot Task can open beside chat and maximize without changing the chat summary', async () => {
  setPaneSession('bot-pane', 'bot-chat')
  setChatSummaryOpen('bot-pane', true)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  let returned = false
  let side = true
  const ws = { dockOpen: false, stableOpenSessionResource: none }
  const props = {
    ws: ws as never,
    user: { id: 'me', name: 'Me' } as never,
    teamId: 'team',
    sessionId: 'bot',
    onSessionChange: (id: string) => {
      props.sessionId = id
    },
    onBack: () => {
      returned = true
    },
  }
  const render = () =>
    root.render(
      createElement(
        WorkspacePaneContext,
        { value: { paneId: 'bot-pane', active: true, cornerPane: false } as never },
        createElement(BotTaskMode, {
          ...props,
          onMaximize: side
            ? () => {
                side = false
              }
            : undefined,
        }),
      ),
    )

  try {
    await act(render)
    const maximize = container.querySelector<HTMLButtonElement>('[aria-label="Maximize"]')
    const close = container.querySelector<HTMLButtonElement>('[aria-label="Close"]')

    assert.ok(maximize && close)
    assert.ok(container.querySelector('[aria-label="Linked tasks · Compare plans"]'))
    const reveal = container.querySelector('.t-skel')

    assert.equal(reveal?.getAttribute('data-state'), 'loading')
    contentOpen = true
    await act(render)
    assert.equal(reveal?.getAttribute('data-state'), 'ready')
    contentOpen = false
    await act(render)
    assert.equal(reveal?.getAttribute('data-state'), 'ready', 'the transcript stays through exit')
    assert.equal(container.querySelector('[aria-label="Back to conversation"]'), null)
    await act(() => close.click())
    assert.equal(returned, true)
    returned = false
    await act(() => maximize.click())
    await act(render)
    assert.equal(container.querySelector('[aria-label="Maximize"]'), null)
    assert.equal(returned, false)
    const toggle = container.querySelector<HTMLButtonElement>('[aria-label="Toggle task summary"]')

    assert.ok(toggle, 'Bot Task has the ordinary Task summary control')
    const header = container.querySelector('header')

    assert.ok(header?.classList.contains('px-3'))
    assert.ok(header.textContent?.includes('Working'))
    ws.dockOpen = false
    await act(render)
    assert.equal(container.querySelector('aside'), null)
    await act(() => toggle.click())
    assert.equal(container.querySelector('aside')?.textContent, 'bot')
    assert.equal(isChatSummaryOpen('bot-pane'), true)
    const switcher = header.querySelector<HTMLButtonElement>(
      '[aria-label="Linked tasks · Compare plans"]',
    )

    assert.ok(switcher)
    await act(() => switcher.click())
    const items = dom.document.querySelectorAll<HTMLElement>('[role="menuitem"]')

    assert.equal(items.length, 2)
    assert.match(items[0].textContent, /Compare plans/)
    assert.match(items[1].textContent, /Review results/)
    await act(() => items[1].click())
    await act(render)
    assert.ok(header.querySelector('[aria-label="Linked tasks · Review results"]'))
    assert.equal(
      container.querySelector('aside'),
      null,
      'switching Tasks closes the previous summary',
    )
    await act(() => toggle.click())
    assert.equal(container.querySelector('aside')?.textContent, 'second-bot')
    await act(() => toggle.click())
    assert.equal(container.querySelector('aside'), null)
    assert.equal(isChatSummaryOpen('bot-pane'), true)
    const back = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Back to conversation'),
    )

    await act(() => back?.click())
    assert.equal(returned, true)
  } finally {
    await act(() => root.unmount())
    assert.equal(isChatSummaryOpen('bot-pane'), true)
    setChatSummaryOpen('bot-pane', false)
    setPaneSession('bot-pane', null)
    await dom.happyDOM.close()
  }
})
