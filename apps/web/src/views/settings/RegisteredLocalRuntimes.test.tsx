import assert from 'node:assert/strict'

import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { RuntimeInstance } from '../../types/runtime'
import type { DesktopMode, DesktopRuntimeCommand, DesktopRuntimeStatus } from '../../workspace-oauth'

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

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { desktopRuntimeKey, useThisComputer } = await import('../../hooks/useThisComputer')
const { LocalAgentsStep } = await import('../onboarding/setup/LocalAgentsStep')
const { agentSetup } = await import('../onboarding/setup/agentSetupStore')
const { LocalExecSection } = await import('./LocalExecSection')
const { LocalRuntimeSection } = await import('./LocalRuntimeSection')
const { ThisComputerCard } = await import('./ThisComputerCard')
const { useDesktopRuntimeAction } = await import('./useDesktopRuntimeAction')
const { queryKeys } = await import('../../lib/query/keys')

const runtime = (
  label: string,
  local: Partial<NonNullable<RuntimeInstance['local']>> = {},
): RuntimeInstance => ({
  id: label,
  provider: 'codex',
  label,
  kind: 'local',
  status: 'active',
  createdAt: '2026-11-21T00:00:00Z',
  local: {
    ownerUserId: 'viewer',
    deviceId: 'mac',
    deviceLabel: 'Mac',
    online: true,
    signedIn: true,
    ...local,
  },
})

function ComputerCardProbe() {
  const action = useDesktopRuntimeAction('viewer', 'team-1')

  return <ThisComputerCard teamId="team-1" modeMutation={action} />
}

function DeviceProbe() {
  const device = useThisComputer()

  return <output data-device>{device?.deviceId}</output>
}

function render(
  section: 'settings' | 'onboarding' | 'local-exec' | 'probe' | 'computer',
  desktop: boolean,
  localRuntime?: (action: DesktopRuntimeCommand) => Promise<DesktopRuntimeStatus>,
) {
  let checks = 0
  let continued = false
  let opened: string | undefined
  const activityRequests: string[] = []
  const changes: unknown[] = []
  const execAuditRequests: string[] = []
  let catalog: RuntimeInstance[] | undefined
  let online = false
  const fetch = globalThis.fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })

  Object.assign(dom, {
    ngertiinDesktop: desktop
      ? { localRuntime, projectDeviceId: async () => (localRuntime ? 'standalone-cli' : 'mac') }
      : undefined,
  })
  globalThis.fetch = (async (path, init) => {
    assert.equal(new Headers(init?.headers).get('x-ngertiin-client'), 'workspace')
    if (path === '/_workspace/agent/devices/mac' && init?.method === 'PATCH') {
      changes.push(JSON.parse(String(init.body)))

      return Response.json({ ok: true })
    }
    assert.equal(init?.method, 'GET')
    if (path === '/_workspace/agent/devices?teamId=team-1')
      return Response.json({
        devices: [
          { ownerUserId: 'teammate', deviceId: 'mac', online: true },
          { ownerUserId: 'viewer', deviceId: 'old-mac', online: true },
          { ownerUserId: 'viewer', deviceId: 'mac', online },
        ],
      })
    if (path === '/_workspace/agent/devices')
      return Response.json({
        devices: [
          { ownerUserId: 'teammate', deviceId: 'mac', label: 'Other account', platform: 'darwin' },
          { ownerUserId: 'viewer', deviceId: 'mac', label: 'My Mac', platform: 'darwin' },
        ],
      })
    if (path === '/_workspace/agent/devices/mac/audit?includeUnfinished=true&limit=20') {
      execAuditRequests.push(path)

      return Response.json({ entries: [], nextCursor: null })
    }
    if (path === '/_workspace/teams') {
      return Response.json({ teams: [{ id: 'team-1', name: 'Team' }] })
    }
    if (typeof path === 'string' && path.startsWith('/_workspace/agent/devices/')) {
      const url = new URL(path, dom.location.href)

      assert.equal(url.pathname, '/_workspace/agent/devices/mac/runtime-activity')
      assert.equal(url.searchParams.get('limit'), '20')
      const before = url.searchParams.get('before')

      activityRequests.push(url.search)
      const id = before ? 'earlier' : 'latest'

      return Response.json({
        entries: [
          {
            id,
            sessionId: id,
            teamId: 'team-1',
            conversationTitle: before ? 'Earlier task' : 'Latest task',
            actorName: 'Owner',
            lastServedAt: '2026-11-21T00:00:00Z',
            turns: 1,
          },
        ],
        nextCursor: before ? null : 'previous+page',
      })
    }
    assert.equal(path, '/_workspace/teams/team-1/agent-runtimes')
    checks++

    return catalog ? Response.json({ runtimes: catalog }) : new Response(null, { status: 503 })
  }) as typeof fetch

  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const user = { id: 'viewer', name: 'Viewer', username: 'viewer', email: 'viewer@example.test' }

  return {
    setCatalog: (next: RuntimeInstance[]) => {
      catalog = next
    },
    checks: () => checks,
    activityRequests,
    changes,
    execAuditRequests,
    continued: () => continued,
    opened: () => opened,
    refreshHost: () => act(async () => { await client.refetchQueries({ queryKey: desktopRuntimeKey(user.id) }) }),
    setOnline: (next: boolean) =>
      act(async () => {
        online = next
        await client.refetchQueries({ queryKey: queryKeys.teamComputers('team-1') })
      }),
    show: () =>
      act(() =>
        root.render(
          <QueryClientProvider client={client}>
            <CurrentUserContext value={user}>
              <DeviceProbe />
              {section === 'computer' && <ComputerCardProbe />}
              {section === 'settings' ? (
                <LocalRuntimeSection
                  currentTeamId="team-1"
                  onOpenConversation={(sessionId) => { opened = sessionId }}
                />
              ) : section === 'onboarding' ? (
                <LocalAgentsStep teamId="team-1" onContinue={() => { continued = true }} />
              ) : section === 'local-exec' ? (
                <LocalExecSection currentTeamId="team-1" />
              ) : null}
            </CurrentUserContext>
          </QueryClientProvider>,
        ),
      ),
    selectMode: async (mode: DesktopMode) => {
      const option = container.querySelector(`[role="radio"][data-desktop-mode="${mode}"]`)

      assert.ok(option instanceof dom.HTMLElement, mode)
      await act(() => option.click())
    },
    click: async (text: string) => {
      const button = [...container.querySelectorAll('button')].find(
        (element) => element.textContent === text,
      )

      assert.ok(button, text)
      await act(() => button.click())
    },
    text: () => container.textContent ?? '',
    device: () => container.querySelector('[data-device]')?.textContent,
    label: () => container.querySelector('input')?.value,
    changeLabel: (label: string) =>
      act(() => {
        const input = container.querySelector('input')

        assert.ok(input)
        const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

        set?.call(input, label)
        input.dispatchEvent(new dom.Event('input', { bubbles: true }))
      }),
    rows: () => [...container.querySelectorAll('li')].map((row) => row.textContent),
    close: async () => {
      await act(() => root.unmount())
      container.remove()
      client.clear()
      agentSetup.close()
      globalThis.fetch = fetch
    },
  }
}

async function until(check: () => void) {
  for (let attempt = 0; ; attempt++) {
    try {
      check()

      return
    } catch (error) {
      if (attempt === 30) throw error
      await act(() => Bun.sleep(10))
    }
  }
}

test('Tauri Settings retries the Team catalog and shows this account’s local runtimes', async () => {
  const ui = render('settings', true)

  try {
    await ui.show()
    await until(() => assert.match(ui.text(), /Could not load runtimes/))
    assert.deepEqual(ui.activityRequests, [])
    ui.setCatalog([
      runtime('My runtime'),
      runtime('My offline runtime', { online: false }),
      runtime('My runtime with unknown sign-in', { signedIn: null }),
      runtime('Another account on this Mac', { ownerUserId: 'teammate' }),
      runtime('My other Mac', { deviceId: 'other-mac' }),
      runtime('A rented Box', { box: { provider: 'instabox' } }),
      { ...runtime('External runtime'), kind: 'external' },
    ])
    await ui.click('Check again')
    await until(() =>
      assert.deepEqual(ui.rows(), [
        'My runtimeCodexReady',
        'My offline runtimeCodexOffline',
        'My runtime with unknown sign-inCodexSign-in status unknown',
      ]),
    )
    assert.equal(ui.checks(), 2)
    await until(() => assert.match(ui.text(), /Latest task/))
    await ui.click('Load more')
    await until(() => assert.match(ui.text(), /Earlier task/))
    await ui.click('Earlier task')
    assert.equal(ui.opened(), 'earlier')
    assert.deepEqual(ui.activityRequests, ['?limit=20', '?limit=20&before=previous%2Bpage'])
  } finally {
    await ui.close()
  }
})

test('Web onboarding can continue or add a Team computer', async () => {
  const ui = render('onboarding', false)

  try {
    ui.setCatalog([])
    await ui.show()
    assert.match(ui.text(), /Give your Bots a computer/)
    await ui.click('Set up later')
    assert.equal(ui.continued(), true)
    await ui.click('Add computer')
    const dialog = dom.document.querySelector('[role="dialog"]')

    assert.ok(dialog)
    assert.match(dialog.textContent, /Where should your Bot work\?/)
    assert.ok(
      [...dialog.querySelectorAll('button')].some((button) =>
        button.textContent.includes('Your own computer'),
      ),
    )
    assert.equal(ui.checks(), 1)
    assert.deepEqual(ui.activityRequests, [])
  } finally {
    await ui.close()
  }
})

test('Full local discovers this Mac’s harnesses without host management controls', async () => {
  const ui = render('onboarding', true, async () => ({
    phase: 'running',
    mode: 'full_local_runtime',
    deviceId: 'mac',
  }))

  try {
    ui.setCatalog([
      runtime('Codex in my-mac.local'),
      runtime('Another Mac', { deviceId: 'other-mac' }),
      runtime('Another account', { ownerUserId: 'teammate' }),
    ])
    await ui.show()
    await until(() => assert.deepEqual(ui.rows(), ['CodexReady', 'Claude CodeInstall', 'OpenCodeInstall', 'PiInstall']))
    assert.doesNotMatch(ui.text(), /Stop local runtime|Check again|Local runtime host running/)
    await ui.click('Continue')
    assert.equal(ui.continued(), true)
  } finally {
    await ui.close()
  }
})

test('an offline desktop reads its host, stops control and switches to Thin client without replay', async () => {
  const actions: DesktopRuntimeCommand[] = []
  let state: DesktopRuntimeStatus = {
    phase: 'running',
    mode: 'full_local_runtime',
    deviceId: 'mac',
    cuaLeaseActive: true,
  }
  const ui = render('computer', true, async (action) => {
    if (action !== 'status') actions.push(action)
    if (typeof action === 'object' && action.action === 'panic_stop')
      state = { ...state, cuaLeaseActive: false }
    if (typeof action === 'object' && action.mode === 'client_only')
      state = { ...state, phase: 'stopped', mode: 'client_only' }

    return state
  })
  const online = onlineManager.isOnline()

  try {
    onlineManager.setOnline(false)
    await ui.show()
    await until(() => assert.match(ui.text(), /Stop now/))
    await ui.click('Stop now')
    await until(() => assert.doesNotMatch(ui.text(), /Stop now/))
    await ui.selectMode('client_only')
    const expected = [{ action: 'panic_stop' }, { action: 'set_mode', mode: 'client_only' }]

    await until(() => assert.deepEqual(actions, expected))
    await act(async () => {
      onlineManager.setOnline(true)
      await Bun.sleep(20)
    })
    assert.deepEqual(actions, expected)
  } finally {
    await ui.close()
    onlineManager.setOnline(online)
  }
})

test('the Mac card waits for server presence for the current owner and replacement device', async () => {
  let state: DesktopRuntimeStatus = {
    phase: 'disconnected',
    mode: 'full_local_runtime',
    deviceId: 'old-mac',
  }
  const ui = render('computer', true, async (action) => {
    if (action === 'start') state = { ...state, phase: 'running', deviceId: 'mac' }

    return state
  })

  try {
    await ui.show()
    await until(() => assert.match(ui.text(), /Reconnect this computer/))
    await ui.click('Reconnect this computer')
    await until(() => assert.match(ui.text(), /Connecting…/))
    await ui.setOnline(false)
    assert.doesNotMatch(ui.text(), /Connected/)
    await ui.setOnline(true)
    await until(() => assert.match(ui.text(), /Connected/))
    await ui.setOnline(false)
    await until(() => assert.doesNotMatch(ui.text(), /Connected/))
  } finally {
    await ui.close()
  }
})

test('a disconnected Mac only rejoins on request and follows the replacement device', async () => {
  let state: DesktopRuntimeStatus = { phase: 'disconnected', deviceId: 'old-mac' }
  const actions: DesktopRuntimeCommand[] = []
  const ui = render('settings', true, async (action) => {
    if (action !== 'status') actions.push(action)
    if (action === 'start') state = { phase: 'running', deviceId: 'mac' }

    return state
  })

  try {
    ui.setCatalog([runtime('Local Codex')])
    await ui.show()
    await until(() => assert.match(ui.text(), /Reconnect this computer/))
    await ui.click('Check again')
    assert.deepEqual(actions, [])
    assert.deepEqual(ui.rows(), [])
    await ui.click('Reconnect this computer')
    await until(() => assert.deepEqual(ui.rows(), ['Local CodexCodexReady']))
    assert.equal(ui.device(), 'mac')
    assert.deepEqual(actions, ['start'])
    assert.doesNotMatch(ui.text(), /Reconnect this computer/)
  } finally {
    await ui.close()
  }
})

test('Tauri can retry a memory-blocked start and stop the registered runtime', async () => {
  let state: DesktopRuntimeStatus = { phase: 'stopped', deviceId: null }
  const actions: DesktopRuntimeCommand[] = []
  const ui = render('settings', true, async (action) => {
    if (action !== 'status') actions.push(action)
    if (action === 'start')
      state = state.phase === 'memory-measurement-unavailable'
        ? { phase: 'memory-pressure', deviceId: null }
        : state.phase === 'memory-pressure'
          ? { phase: 'running', deviceId: 'mac' }
          : { phase: 'memory-measurement-unavailable', deviceId: null }
    if (action === 'stop') state = { phase: 'stopped', deviceId: 'mac' }

    return state
  })

  try {
    ui.setCatalog([runtime('Packaged Codex', { signedIn: false })])
    await ui.show()
    await until(() => assert.match(ui.text(), /Start local runtime/))
    assert.deepEqual(ui.rows(), [])
    await ui.click('Start local runtime')
    await until(() => assert.match(ui.text(), /memory usage could not be measured/))
    await ui.click('Start local runtime')
    await until(() => assert.match(ui.text(), /computer is low on memory/))
    await ui.click('Start local runtime')
    await until(() => assert.deepEqual(ui.rows(), ['Packaged CodexCodexSign in']))
    assert.equal(ui.device(), 'mac')
    assert.match(ui.text(), /Local runtime host running/)
    await ui.click('Stop local runtime')
    await until(() => assert.match(ui.text(), /Start local runtime/))
    assert.deepEqual(actions, ['start', 'start', 'start', 'stop'])
  } finally {
    await ui.close()
  }
})

test('the workspace receives the registered Tauri device identity after an initial CLI fallback without opening Settings', async () => {
  let state: DesktopRuntimeStatus = { phase: 'running', deviceId: null }
  const ui = render('probe', true, async () => state)

  try {
    await ui.show()
    await until(() => assert.equal(ui.device(), 'standalone-cli'))
    state = { phase: 'running', deviceId: 'mac' }
    await ui.refreshHost()
    await until(() => assert.equal(ui.device(), 'mac'))
  } finally {
    await ui.close()
  }
})

test('Local exec looks up the signed-in owner’s computer and updates its server label', async () => {
  const ui = render('local-exec', true, async () => ({ phase: 'stopped', deviceId: 'mac' }))

  try {
    await ui.show()
    await until(() => assert.equal(ui.label(), 'My Mac'))
    await until(() => assert.match(ui.text(), /Nothing has run on this computer yet/))
    assert.equal(ui.execAuditRequests.length, 1)
    await ui.changeLabel('  Renamed Mac ')
    await ui.click('Save')
    await until(() => assert.equal(ui.label(), 'Renamed Mac'))
    assert.deepEqual(ui.changes, [{ label: 'Renamed Mac' }])
  } finally {
    await ui.close()
  }
})
