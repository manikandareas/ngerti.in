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
  useSidebarHelp: () => ({ update: null, unread: false, markSeen: () => {}, items: null, overlays: null }),
}))

// Opening the menu asks for the other signed-in accounts.
Reflect.set(dom, 'api', { authListAccounts: async () => [] })

const { SidebarFooter } = await import('./SidebarFooter')
const { createRoot } = await import('react-dom/client')

test('the footer badge menu lists teams, then the team pages with computers first', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const actions: string[] = []

  try {
    await act(() =>
      root.render(
        createElement(SidebarFooter, {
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
    await act(async () => {
      container.querySelector('button')!.click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    const items = [...dom.document.querySelectorAll('[role="menuitem"]')]

    assert.deepEqual(
      items.map((item) =>
        item.textContent?.trim().replace(/^(Computers & runtimes|Team settings).*/, '$1'),
      ),
      ['Example workspace', 'Other workspace', 'Computers & runtimes', 'Team settings', 'My preferences'],
    )
    assert.ok(items[2]?.querySelector('kbd'))
    await act(() => (items[2] as unknown as HTMLElement).click())
    assert.deepEqual(actions, ['computers'])
  } finally {
    await act(() => root.unmount())
  }
})
