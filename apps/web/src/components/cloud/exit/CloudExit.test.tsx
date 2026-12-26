import { afterEach, beforeEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { en } from './copy.en'
import { id as indonesian } from './copy.id'

import type { CloudSummary } from '../../../api/cloud'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'

const dom = new Window({ url: 'http://localhost/' })

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Sent = { path: string; body: unknown; key?: string }
let sent: Sent[]
let answers: (() => Response | Promise<Response>)[]
let saved: string[]

const refusal = (code: string, details?: unknown) => () =>
  Response.json({ code, message: 'Refused', details }, { status: 403 })

mock.module('../../../hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ id: 'user', cloudEnabled: true }),
}))
mock.module('../../../workspace-request', () => ({
  workspaceDocumentSignal: () => new AbortController().signal,
  workspaceError: async (response: Response) =>
    new Error(`__ATLAS_API_ERROR__${await response.text()}`),
  workspaceFetch: (
    path: string,
    _method: string,
    body: unknown,
    _signal: AbortSignal,
    headers?: Record<string, string>,
  ) => {
    sent.push({ path, body, key: headers?.['Idempotency-Key'] })
    const answer = answers.shift()

    return answer ? Promise.resolve(answer()) : Promise.reject(new Error('offline'))
  },
}))
mock.module('../../../workspace-download', () => ({
  downloadWorkspaceZip: (_response: Response, name: string) => {
    saved.push(name)

    return Promise.resolve()
  },
}))
mock.module('../../Modal', () => ({
  Modal: ({ title, children, footer }: Record<'title' | 'children' | 'footer', ReactNode>) => (
    <div role="dialog">
      {title}
      {children}
      {footer}
    </div>
  ),
}))
mock.module('../../ui/input', () => ({
  Input: (props: React.ComponentProps<'input'>) => <input {...props} />,
}))
mock.module('../CloudNotice', () => ({
  Detail: ({ label, children }: { label: string; children: ReactNode }) => (
    <div>
      {label}: {children}
    </div>
  ),
}))

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { onStepUp } = await import('../../../lib/stepUp')
const { CloudExit } = await import('./CloudExit')

const computerId = 'box'
const computer = { id: computerId, state: 'running', generation: 7, retentionUntil: null }
const base = {
  asOf: '2026-01-01T00:01:00Z',
  computer,
  routines: [{ id: 'r', enabled: true }],
  activeRun: null,
} as unknown as CloudSummary
const prepared = () =>
  Response.json({
    id: 'export',
    conversations: 4,
    files: 2,
    bytes: 3 * 1024 * 1024,
    omitted: { conversations: 0, files: 1 },
    expiresAt: '2026-01-01T00:11:00Z',
  })

let root: Root
let box: ReturnType<typeof dom.document.createElement>
let client: InstanceType<typeof QueryClient>

const draw = (summary: CloudSummary) =>
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <CloudExit teamId="team" summary={summary} team="Team" />
      </QueryClientProvider>,
    ),
  )
const button = (text: string) =>
  [...box.querySelectorAll('button')].findLast((item) => item.textContent === text)

async function press(text: string) {
  const found = button(text)

  if (!found) throw new Error(`Missing ${text}`)
  await act(async () => {
    found.click()
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

async function type(value: string) {
  const input = box.querySelector('input')

  if (!input) throw new Error('Missing input')
  await act(() => {
    // React tracks the value it set, so write through the prototype.
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
      input,
      value,
    )
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  sent = []
  answers = []
  saved = []
  client = new QueryClient()
  box = dom.document.createElement('div')
  dom.document.body.append(box)
  root = createRoot(box as unknown as HTMLElement)
})
afterEach(async () => {
  Reflect.deleteProperty(dom, 'ngertiinDesktop')
  onStepUp(null)
  await act(() => root.unmount())
  box.remove()
  client.clear()
})

test('an export shows its scope, size and deadline before downloading', async () => {
  await draw({ ...base, computer: null })
  expect(button(en.delete)).toBeUndefined()
  await press(en.export)
  expect(box.textContent).toContain(en.exportExcluded)
  answers = [prepared, () => new Response('zip')]
  await press(en.prepare)
  expect(box.textContent).toContain('Size: 3 MiB')
  expect(box.textContent).toContain('Left out: 0 conversations and 1 attachments')
  await press(en.download)
  expect(saved).toEqual(['ngertiin-private-export.zip'])
  expect(box.textContent).toContain(en.started)
  expect(box.textContent).not.toContain(en.saved)
  expect(sent.map((row) => row.path)).toEqual([
    '/teams/team/cloud/exports',
    '/teams/team/cloud/exports/export/download',
  ])
})

test('a pending export keeps keyboard focus without accepting a second request', async () => {
  const pending = Promise.withResolvers<Response>()

  await draw(base)
  await press(en.export)
  answers = [() => pending.promise]
  button(en.prepare)?.focus()
  await press(en.prepare)
  expect(button(en.preparing)?.getAttribute('aria-disabled')).toBe('true')
  await press(en.preparing)
  expect(sent).toHaveLength(1)
  await act(async () => {
    pending.resolve(prepared())
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  expect(dom.document.activeElement).toBe(button(en.download))
})

test('desktop keeps the prepared ZIP after cancellation and confirms only a completed save', async () => {
  const requests: [string, string][] = []
  const statuses = [204, 507, 201]

  Object.assign(dom, {
    ngertiinDesktop: {
      saveCloudExport(team: string, id: string, signal: AbortSignal) {
        expect(signal.aborted).toBe(false)
        requests.push([team, id])

        return Promise.resolve(new Response(null, { status: statuses.shift() }))
      },
    },
  })
  await draw(base)
  await press(en.export)
  answers = [prepared]
  await press(en.prepare)
  await press(en.download)
  expect(box.querySelector('[role=alert]')).toBeNull()
  expect(box.textContent).not.toContain(en.saved)
  expect(box.textContent).not.toContain(en.started)
  await press(en.download)
  expect(box.querySelector('[role=alert]')?.textContent).toBe(en.saveFailed)
  await press(en.download)
  expect(box.querySelector('[role=alert]')).toBeNull()
  expect(box.textContent).toContain(en.saved)
  expect(requests).toEqual(Array(3).fill(['team', 'export']))
  expect(sent).toHaveLength(1)
  expect(saved).toEqual([])
})

test('desktop handles revocation while the save dialog is open', async () => {
  Object.assign(dom, { ngertiinDesktop: { saveCloudExport: refusal('not_found') } })
  await draw({ ...base, computer: { ...computer, state: 'ready' } })
  await press(en.diskExport)
  answers = [prepared]
  await press(en.prepare)
  await press(en.download)
  expect(box.querySelector('[role=alert]')?.textContent).toBe(en.gone)
  expect(button(en.prepare)).toBeDefined()
  expect(saved).toEqual([])
})

test('a revoked export offers a new one', async () => {
  await draw(base)
  await press(en.export)
  answers = [prepared, refusal('not_found')]
  await press(en.prepare)
  await press(en.download)
  expect(box.querySelector('[role=alert]')?.textContent).toBe(en.gone)
  expect(button(en.prepare)).toBeDefined()
})

test('a deletion needs the typed word and names the exact Computer', async () => {
  await draw(base)
  await press(en.delete)
  const description = box.querySelector('input')?.getAttribute('aria-describedby')

  expect(dom.document.getElementById(description ?? '')?.textContent).toBe(en.lost)
  expect(box.textContent).toContain(en.routines)
  expect(button(en.delete)?.disabled).toBe(true)
  await type('delete')
  expect(button(en.delete)?.disabled).toBe(true)
  await type('DELETE')
  await press(en.delete)
  answers = [() => Response.json({ id: computerId, revision: 7 })]
  await press(en.delete)
  expect(sent[0]?.body).toEqual({
    resource: 'computer',
    computerId,
    generation: 7,
    confirmation: 'DELETE',
  })
  expect(sent[1]).toEqual(sent[0] as Sent)
  expect(box.querySelector('[role=dialog]')).toBeNull()
})

test('another generation has to be reviewed again', async () => {
  await draw(base)
  await press(en.delete)
  await type('DELETE')
  await draw({ ...base, computer: { ...computer, generation: 8 } })
  expect(button(en.delete)?.disabled).toBe(true)
  expect(box.querySelector('[role=alert]')?.textContent).toBe(en.changed)
})

test('a stale sign-in explains itself, and a code repeats the same request', async () => {
  await draw(base)
  await press(en.export)
  answers = [refusal('reauth_required', { method: 'sign_in' })]
  await press(en.prepare)
  expect(box.querySelector('[role=alert]')?.textContent).toBe(en.signIn)
  onStepUp(() => Promise.resolve(true))
  answers = [refusal('reauth_required', { method: 'mfa' }), prepared]
  await press(en.prepare)
  expect(box.textContent).toContain(en.ready)
  expect(new Set(sent.map((row) => row.key)).size).toBe(1)
})

test.each([
  { state: 'cleanup_pending', retentionUntil: null },
  { state: 'pausing', retentionUntil: base.asOf },
])('a deletion in progress stays visible: $state', async (patch) => {
  await draw({ ...base, computer: { ...computer, ...patch } })
  expect(box.querySelector('[role=status]')?.textContent).toBe(en.pending)
  expect(button(en.delete)).toBeUndefined()
})

const slots = (text: string) => (text.match(/\{\w+\}/g) ?? []).toSorted()

test('both languages fill the same placeholders', () => {
  for (const key of Object.keys(en) as (keyof typeof en)[])
    expect(slots(indonesian[key])).toEqual(slots(en[key]))
})
