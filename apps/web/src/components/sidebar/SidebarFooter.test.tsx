import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

// The help items read the desktop updater and changelog, which a test has none of.
mock.module('./useSidebarHelp', () => ({
  useSidebarHelp: () => ({
    update: null,
    unread: false,
    markSeen: () => {},
    items: null,
    overlays: null,
  }),
}))

// Opening the menu asks for the other signed-in accounts.
Reflect.set(dom, 'api', { authListAccounts: async () => [] })

const { SidebarFooter } = await import('./SidebarFooter')
const { SidebarMarketplace, WorkspaceShortcuts } = await import('./WorkspaceShortcuts')
const { createRoot } = await import('react-dom/client')

test('Marketplace sits beside the profile, which keeps the team switcher and one Settings entry', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const actions: string[] = []

  try {
    await act(() =>
      root.render(
        createElement(SidebarFooter, {
          marketplace: createElement(SidebarMarketplace, {
            active: 'team.chats',
            onSelect: (key) => actions.push(key),
          }),
          teamSegment: {
            label: 'Example workspace',
            options: [
              { key: 'a', label: 'Example workspace', selected: true, onPick: () => {} },
              { key: 'b', label: 'Other workspace', onPick: () => actions.push('switch') },
            ],
          },
          onOpenComputers: () => actions.push('computers'),
          onOpenSettings: () => actions.push('settings'),
          onOpenMyPreferences: () => actions.push('preferences'),
        }),
      ),
    )
    const controls = container.querySelectorAll('button')

    assert.equal(controls.length, 2)
    assert.equal(controls[1]?.textContent?.trim(), 'Marketplace')
    await act(() => controls[1].click())
    assert.deepEqual(actions, ['team.integrations'])
    await act(async () => {
      controls[0].click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    const items = [...dom.document.querySelectorAll('[role="menuitem"]')]

    assert.deepEqual(
      items.map((item) => item.textContent?.trim()),
      ['Example workspace', 'Other workspace', 'Settings'],
    )
    await act(() => (items[2] as unknown as HTMLElement).click())
    assert.deepEqual(actions, ['team.integrations', 'settings'])
  } finally {
    await act(() => root.unmount())
  }
})

test('the three shortcuts keep their order and show the selected destination', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const actions: string[] = []
  const buttons = () => [...container.querySelectorAll('button')]
  const render = (active: string) =>
    act(() =>
      root.render(
        createElement(WorkspaceShortcuts, {
          active,
          inboxCount: 2,
          onSelect: (key) => actions.push(key),
        }),
      ),
    )

  try {
    await render('team.chats')
    assert.deepEqual(
      buttons().map((b) => b.getAttribute('aria-label')),
      ['Chat', 'Inbox', 'Board'],
    )
    assert.equal(buttons()[0].getAttribute('aria-current'), 'page')
    assert.equal(buttons()[1].getAttribute('aria-description'), '2')
    for (const button of buttons()) await act(() => button.click())
    assert.deepEqual(actions, ['team.chats', 'team.inbox', 'team.board'])
    await render('team.board')
    assert.deepEqual(
      buttons().map((b) => b.getAttribute('aria-current')),
      [null, null, 'page'],
    )
  } finally {
    await act(() => root.unmount())
  }
})
