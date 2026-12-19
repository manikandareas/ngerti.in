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

// The page lists its computers and, below them, two runtimes.
void mock.module('./AgentSection', () => ({
  AgentSection: ({
    onCount,
    controls,
  }: {
    onCount: (count: number) => void
    controls: React.ReactNode
  }) => {
    onCount(2)

    return controls
  },
}))

mock.module('../../hooks/useThisComputer', () => ({
  useDesktopRuntimeStatus: () => ({}),
  useDesktopDevice: () => ({}),
  useThisComputerConnection: () => undefined,
}))
mock.module('./useDesktopRuntimeAction', () => ({ useDesktopRuntimeAction: () => ({}) }))

const { ComputersSection } = await import('./ComputersSection')
const { createRoot } = await import('react-dom/client')

test('the Computers page shows no item count, and switches between overview and settings', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() =>
      root.render(
        createElement(ComputersSection, {
          team: { id: 'team-1', role: 'ADMINISTRATOR' } as never,
        }),
      ),
    )
    const settings = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Settings',
    )

    assert.ok(settings)
    assert.match(container.textContent, /Overview/)
    await act(() => settings.click())
    assert.equal(settings.getAttribute('aria-pressed'), 'true')
    assert.doesNotMatch(container.textContent ?? '', /items?\b/)
  } finally {
    await act(() => root.unmount())
  }
})
