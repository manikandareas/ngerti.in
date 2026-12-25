import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Pairing, PairingStatus } from '../../types'

async function mount(answers: PairingStatus[]) {
  const dom = new Window({ url: 'https://ngertiin.example/teams' })
  const ticks: (() => void)[] = []
  const made: string[] = []

  Object.assign(dom, {
    api: {
      atlasCreatePairing: async (): Promise<Pairing> => {
        const id = `code-${String(made.length + 1)}`

        made.push(id)

        return {
          id,
          url: `https://ngertiin.example/pair#${id}`,
          expiresAt: new Date(Date.now() + 120_000).toISOString(),
        }
      },
      atlasPairingStatus: async () => answers.shift() ?? { status: 'waiting' },
    },
  })
  dom.setInterval = ((run: () => void) => ticks.push(run)) as never
  dom.clearInterval = ((id: number) => {
    ticks[id - 1] = () => undefined
  }) as never
  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    location: dom.location,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })

  const { createRoot } = await import('react-dom/client')
  const { PairPhone } = await import('./PairPhone')
  const root = dom.document.createElement('div')
  let connected = 0

  dom.document.body.append(root)
  await act(async () =>
    createRoot(root as never).render(createElement(PairPhone, { onConnected: () => connected++ })),
  )

  return {
    made,
    text: () => root.textContent,
    qr: () => root.querySelector('svg[role=img]'),
    connected: () => connected,
    click: (name: string) =>
      act(async () => {
        const button = [...root.querySelectorAll('button')].find((b) => b.textContent === name)

        button!.click()
      }),
    tick: () => act(async () => ticks.forEach((run) => run())),
  }
}

test('shows a code, replaces an old one and says when the phone is in', async () => {
  const page = await mount([
    { status: 'waiting' },
    { status: 'expired' },
    { status: 'connected', device: 'Ngertiin for iOS' },
  ])

  assert.equal(page.qr(), null)
  await page.click('Show code')
  assert.ok(page.qr())
  assert.match(page.text(), /ngertiin\.example/)
  assert.doesNotMatch(page.text(), /code-1/)
  await page.tick()
  assert.deepEqual(page.made, ['code-1'])
  await page.tick()
  assert.deepEqual(page.made, ['code-1', 'code-2'])
  await page.tick()
  assert.match(page.text(), /Ngertiin for iOS is connected/)
  assert.equal(page.qr(), null)
  assert.equal(page.connected(), 1)
})

test('stops making codes when nobody scans', async () => {
  const page = await mount(Array.from({ length: 9 }, () => ({ status: 'expired' as const })))

  await page.click('Show code')
  for (let i = 0; i < 8; i++) await page.tick()
  assert.equal(page.made.length, 5)
  assert.match(page.text(), /Show a new code/)
})
