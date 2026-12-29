import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

mock.module('../agent/AgentAvatar', () => ({
  AgentAvatar: ({ size }: { size: number }) =>
    createElement('span', { 'data-avatar-size': String(size) }),
}))
mock.module('../secondary-sidebar/EditBotDialog', () => ({
  EditBotDialog: () => createElement('div', { role: 'dialog' }, 'Edit Bot dialog'),
}))

const dom = new Window()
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
const { BotIdentity } = await import('./BotIdentity')
const { ChatWorkMenu } = await import('./ChatWorkMenu')

type Props = Parameters<typeof BotIdentity>[0]

async function render(props: Partial<Props>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(BotIdentity, {
        teamId: 'team',
        bot: 'bot',
        title: 'Scout',
        agent: { provider: 'claude-code' },
        runtimeLabel: 'MacBook',
        owned: true,
        canOpenDesktop: false,
        onEdited: () => null,
        ...props,
      }),
    )
  })

  return {
    container,
    button: (name: string) =>
      [...container.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === name || button.textContent === name,
      ),
    unmount: () => act(() => root.unmount()),
  }
}

test("the identity shows the Bot's details, linked work and owner controls", async () => {
  const workMenu = (
    <ChatWorkMenu
      linked={{
        work: [
          {
            id: 'work',
            sourceId: 'bot',
            sessionId: 'background',
            mode: 'flow',
            title: 'Review notes',
            at: '2026-01-01T00:00:00Z',
            status: 'working',
          },
        ],
        earlier: undefined,
      }}
      onOpen={() => null}
    />
  )
  const card = await render({ workMenu, canOpenDesktop: true })

  assert.ok(card.container.querySelector('[data-avatar-size="96"]'))
  assert.match(card.container.textContent, /Scout/)
  assert.match(card.container.textContent, /MacBook · Claude Code/)
  assert.ok(card.button('Linked tasks · 1 working'))
  assert.equal(card.button('Open Task'), undefined)
  assert.ok(card.button('Desktop'))
  const edit = card.button('Edit Bot')

  assert.ok(edit)
  await act(async () => edit.click())
  assert.match(card.container.textContent, /Edit Bot dialog/)
  await card.unmount()
})

test('an unconfigured Chief has no misleading runtime or online indicator', async () => {
  const card = await render({
    agent: { provider: 'claude-code', isChiefOfStaff: true },
    needsRuntime: true,
    canOpenDesktop: true,
  })

  assert.match(card.container.textContent, /Setup required/)
  assert.match(card.container.textContent, /Chief of Staff/)
  assert.doesNotMatch(card.container.textContent, /Claude Code|Online/)
  assert.equal(card.button('Desktop'), undefined)
  await card.unmount()
})

test("a teammate's Bot has no Edit Bot, and no Task or Desktop it may not open", async () => {
  const card = await render({ owned: false })

  assert.equal(card.button('Edit Bot'), undefined)
  assert.equal(card.button('Open Task'), undefined)
  assert.equal(card.button('Desktop'), undefined)
  await card.unmount()
})
