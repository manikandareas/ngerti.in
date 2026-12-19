import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useContext } from 'react'

import type { ContextType } from 'react'

const dom = new Window()

Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })
const timers = new Map<number, () => void>()

Object.defineProperty(dom, 'setInterval', {
  value: (callback: () => void, ms: number) => {
    timers.set(ms, callback)

    return ms
  },
})
Object.defineProperty(dom, 'clearInterval', { value: (id: number) => timers.delete(id) })
const requests = mock(async () => ({ enabled: false, requests: [] }))

mock.module('../../i18n', () => ({ locale: 'id' }))
mock.module('../../workspace-request', () => ({
  request: requests,
  workspaceDocumentSignal: () => new AbortController().signal,
}))

const { Context } = await import('./access')
const { WebsiteAccessProvider } = await import('./WebsiteAccessProvider')
const { createRoot } = await import('react-dom/client')

test('focus and timers never open Keychain, even after a denied device check', async () => {
  const calls: string[] = []
  let state = 'locked'

  Object.assign(dom, {
    ngertiinDesktop: {
      websiteHeartbeat: true,
      websiteCredentials: async ({ action }: { action: string }) => {
        calls.push(action)

        return { state }
      },
    },
  })
  let access: ContextType<typeof Context> = null

  function Chat() {
    access = useContext(Context)

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const focusAndTick = async () => {
    await act(async () => {
      dom.dispatchEvent(new dom.Event('focus'))
      timers.get(5000)?.()
      timers.get(15_000)?.()
    })
  }

  try {
    await act(() =>
      root.render(
        <WebsiteAccessProvider active teamId="team" userId="owner">
          <Chat />
        </WebsiteAccessProvider>,
      ),
    )
    await act(async () => {
      await dom.happyDOM.waitUntilComplete()
    })
    assert.ok(requests.mock.calls.length > 0)
    await focusAndTick()
    assert.deepEqual(calls, [])
    await act(async () => access?.sync())
    await focusAndTick()
    assert.deepEqual(calls, ['check'])
    state = 'ready'
    await act(async () => access?.sync())
    await focusAndTick()
    assert.deepEqual(calls, ['check', 'check', 'heartbeat'])
  } finally {
    await act(() => root.unmount())
  }
  assert.equal(timers.size, 0)
})
