import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SshJoinResult } from '../../api/device-types'
import type { ReactNode } from 'react'

const dom = new Window({ url: 'http://127.0.0.1:8331' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../components/Modal', () => ({
  Modal: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
mock.module('./SshHostField', () => ({
  SshHostField: ({ onSubmit, onChange }: { onSubmit: () => void; onChange: (host: string) => void }) =>
    createElement(
      'div',
      null,
      createElement('button', { onClick: () => onChange('operator@team-vps') }, 'Enter SSH host'),
      createElement('button', { onClick: onSubmit }, 'Submit SSH host'),
    ),
}))

const { JoinDialog } = await import('./JoinDialog')
const { createRoot } = await import('react-dom/client')
const token = { token: 'fixture-join-token', expiresAt: '', apiUrl: 'https://workspace.test' }

test('Web shows the manual join, while Tauri can start and close an SSH join', async () => {
  const requests: [id: string, host: string][] = []
  const cancelled: string[] = []
  let finishJoin: ((result: SshJoinResult) => void) | undefined
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const view = () => <JoinDialog join={token} onClose={() => {}} />
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find(
      (element) => element.textContent === label,
    )

    assert.ok(button, label)
    await act(() => button.click())
  }

  try {
    await act(() => root.render(view()))
    assert.match(container.textContent ?? '', /--api-url https:\/\/workspace.test/)
    assert.doesNotMatch(container.textContent ?? '', /Submit SSH host/)

    Object.assign(dom, {
      ngertiinDesktop: {
        sshJoin(id: string, host: string) {
          requests.push([id, host])

          return new Promise<SshJoinResult>((resolve) => {
            finishJoin = resolve
          })
        },
        async sshJoinCancel(id: string) {
          cancelled.push(id)
          finishJoin?.({ ok: false, problem: 'failed' })
        },
      },
    })
    await act(() => root.render(view()))
    await click('Enter SSH host')
    await click('Submit SSH host')
    assert.deepEqual(requests.map(([, host]) => host), ['operator@team-vps'])
    assert.match(container.textContent ?? '', /Connecting…/)
    await act(() => root.render(null))
    assert.deepEqual(cancelled, [requests[0]![0]])
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})
