import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { useDetailSidebarTransition } from './useDetailSidebarTransition.ts'

const close = () => undefined

function Panel() {
  const { open, contentOpen } = useDetailSidebarTransition(close)

  return createElement('p', null, `${String(open)} ${String(contentOpen)}`)
}

test('the content still opens in a covered window, which gets no animation frames', async (t) => {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { value, configurable: true })
  dom.requestAnimationFrame = (() => 0) as unknown as typeof dom.requestAnimationFrame
  t.mock.timers.enable({ apis: ['setTimeout'] })
  Object.assign(dom, { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout })
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () => root.render(createElement(Panel)))
  assert.equal(host.textContent, 'false false')
  await act(async () => t.mock.timers.tick(1000))
  assert.equal(host.textContent, 'true true')
  await act(async () => root.unmount())
})
