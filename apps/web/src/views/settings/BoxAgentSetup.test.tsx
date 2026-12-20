import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ReactNode } from 'react'

const dom = new Window({ url: 'http://127.0.0.1:8331' })
const globals: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../components/Modal', () => ({
  Modal: ({ children, footer, title }: { children: ReactNode; footer: ReactNode; title: string }) => (
    <section aria-label={title}>{children}{footer}</section>
  ),
}))
const failures: string[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { apiError: (title: string) => failures.push(title) },
}))
mock.module('./RuntimeLoginBody', () => ({
  RuntimeLoginBody: () => <p>Pending runtime sign-in</p>,
}))
mock.module('./useRuntimeLogin', () => ({
  useRuntimeLogin: () => ({ closing: false, cancel: async () => true }),
}))

await import('../../workspace-client')
const { BoxAgentSetup } = await import('./BoxAgentSetup')
const { api } = await import('../../api')
const { createRoot } = await import('react-dom/client')

const teamId = '69e989027ab63e8d6a0ffcb6'
const devicePath = '/_workspace/agent/devices/mac/agents'
const device = { deviceId: 'mac', label: 'My Mac', platform: 'darwin' }

test('the workspace setup retries with one agent id and cancels that pending agent', async () => {
  const requests: { method: string | undefined; path: unknown; body: unknown }[] = []
  const done: (string | null)[] = []
  const fetch = globalThis.fetch
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  globalThis.fetch = (async (path, init) => {
    assert.equal(new Headers(init?.headers).get('x-ngertiin-client'), 'workspace')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined

    requests.push({ method: init?.method, path, body })
    if (init?.method === 'POST') {
      assert.equal(path, devicePath)
      if (requests.length === 1)
        return Response.json({ error: { message: 'Response was lost' } }, { status: 504 })

      return Response.json({
        instanceId: body.instanceId,
        runtimeId: `local_owner_mac_codex_${body.instanceId}`,
        provider: 'codex',
        label: 'Codex',
        state: 'pending',
      }, { status: 201 })
    }

    return new Response(null, { status: 204 })
  }) as typeof fetch

  const submit = () => act(() => {
    const form = container.querySelector('form')

    assert.ok(form)
    form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
  })

  try {
    await act(() => root.render(
      <BoxAgentSetup teamId={teamId} device={device} provider="codex" agents={[]} onDone={(id) => done.push(id)} />,
    ))
    await submit()
    assert.deepEqual(failures, ['Could not add Codex'])
    await submit()
    const first = requests[0]?.body as { instanceId: string }

    assert.match(first.instanceId, /^[0-9a-f-]{36}$/u)
    assert.deepEqual(requests[0], requests[1])
    assert.deepEqual(first, { teamId, provider: 'codex', instanceId: first.instanceId })
    assert.match(container.textContent ?? '', /Pending runtime sign-in/)
    const close = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Close')

    assert.ok(close)
    await act(() => close.click())
    assert.deepEqual(requests[2], {
      method: 'DELETE',
      path: `${devicePath}/${first.instanceId}?teamId=${teamId}&pendingOnly=true`,
      body: undefined,
    })
    assert.deepEqual(done, [null])
  } finally {
    await act(() => root.unmount())
    container.remove()
    globalThis.fetch = fetch
  }
})

test('the workspace scopes agent rename, offline removal and sign-in requests to their target', async () => {
  const calls: unknown[][] = []
  const fetch = globalThis.fetch
  const runtime = 'local_owner_mac_codex'
  const signIn = `/_workspace/teams/${teamId}/agent-runtimes/${runtime}/sign-in-requests`

  globalThis.fetch = (async (path, init) => {
    calls.push([init?.method, path, init?.body ? JSON.parse(String(init.body)) : null])

    return init?.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json({ ok: true })
  }) as typeof fetch
  try {
    await api.boxRenameAgent('mac', teamId, 'codex', '')
    await api.boxRemoveAgent('mac', teamId, 'codex', true)
    await api.runtimeSignInAsk(teamId, runtime, 'task-1')
    await api.runtimeSignInSettle(teamId, runtime)
    assert.deepEqual(calls, [
      ['PATCH', `${devicePath}/codex`, { teamId, label: '' }],
      ['DELETE', `${devicePath}/codex?teamId=${teamId}&force=true`, null],
      ['POST', signIn, { sessionId: 'task-1' }],
      ['DELETE', signIn, null],
    ])
  } finally {
    globalThis.fetch = fetch
  }
})

test('first Codex account skips naming and starts once on the selected computer', async () => {
  const fetch = globalThis.fetch
  const container = dom.document.createElement('div')
  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const paths: unknown[] = []
  globalThis.fetch = (async (path, init) => {
    paths.push(path)
    const body = JSON.parse(String(init?.body))
    return Response.json({ ...body, runtimeId: 'codex-on-mac', label: 'Codex', state: 'pending' })
  }) as typeof fetch
  try {
    await act(() =>
      root.render(
        <BoxAgentSetup
          quick
          teamId={teamId}
          device={device}
          provider="codex"
          agents={[]}
          onDone={() => {}}
        />,
      ),
    )
    assert.deepEqual(paths, [devicePath])
    assert.match(container.textContent ?? '', /Pending runtime sign-in/)
    assert.equal(container.querySelector('form'), null)
  } finally {
    await act(() => root.unmount())
    globalThis.fetch = fetch
    container.remove()
  }
})
