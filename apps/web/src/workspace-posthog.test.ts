import assert from 'node:assert/strict'
import test from 'node:test'

import { workspacePosthog } from './workspace-posthog.ts'

test('PostHog connects and selects projects using the upstream workspace API', async () => {
  const originalFetch = globalThis.fetch
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const origin = 'http://127.0.0.1:9000'

  Object.defineProperty(globalThis, 'window', { configurable: true, value: { ngertiinDesktop: {} } })
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { origin, hostname: '127.0.0.1' } })
  const team = '0123456789abcdef01234567'
  const binding = 'a'.repeat(24)
  const state = 'b'.repeat(48)
  const base = `/_workspace/teams/${team}/posthog-integrations`
  const project = { id: 42, name: 'Fixture' }
  const integration = { id: binding, label: 'Analytics', projects: [project] }
  const calls: string[] = []

  globalThis.fetch = (async (url, init) => {
    const path = String(url)
    const method = init?.method

    calls.push(`${method} ${path}`)
    if (path === `${base}/start-oauth`) {
      assert.deepEqual(JSON.parse(String(init?.body)), { label: 'Analytics', region: 'us', workspaceReturn: { kind: 'desktop', origin } })

      return Response.json({ authorizeUrl: 'https://example.test/posthog', state })
    }
    if (path === '/_desktop/personal-credential/authorize') {
      assert.deepEqual(JSON.parse(String(init?.body)), { provider: 'posthog', state, authorizeUrl: 'https://example.test/posthog' })

      return Response.json({ provider: 'posthog', state, code: 'fixture-completion' })
    }
    if (path.endsWith('/complete')) return Response.json({ binding_id: binding, team_id: team, account_name: 'Fixture' })
    if (path === `${base}/scope-catalog`) return Response.json({ fixedScopes: [], resources: [], presets: [] })
    if (path === base) return Response.json({ integrations: [integration] })
    if (path.endsWith('/available-projects')) return Response.json({ projects: [project] })
    if (path.endsWith('/projects')) {
      assert.deepEqual(JSON.parse(String(init?.body)), { projectIds: [42] })

      return Response.json(integration)
    }
    if (path.endsWith('/access')) return Response.json({ memberAllowList: ['fixture'] })
    assert.equal(method, 'DELETE')

    return new Response(null, { status: 204 })
  }) as typeof fetch

  try {
    await workspacePosthog.atlasGetPosthogScopeCatalog(team)
    assert.deepEqual(await workspacePosthog.atlasStartPosthogOAuth(team, { label: 'Analytics', region: 'us' }), { ok: true, bindingId: binding, teamId: team, accountName: 'Fixture' })
    assert.deepEqual(await workspacePosthog.atlasListPosthogIntegrations(team), [integration])
    assert.deepEqual(await workspacePosthog.atlasListPosthogAvailableProjects(team, binding), [project])
    assert.deepEqual(await workspacePosthog.atlasUpdatePosthogProjects(team, binding, [42]), integration)
    await workspacePosthog.atlasGetPosthogIntegrationAccess(team, binding)
    await workspacePosthog.atlasUpdatePosthogIntegrationAccess(team, binding, { memberAllowList: ['fixture'] })
    await workspacePosthog.atlasUnbindPosthogIntegration(team, binding)
    assert.deepEqual(calls, [
      `GET ${base}/scope-catalog`, `POST ${base}/start-oauth`, 'POST /_desktop/personal-credential/authorize',
      `POST /_workspace/teams/${team}/connector-oauth/${state}/complete`, `GET ${base}`, `GET ${base}/${binding}/available-projects`,
      `PUT ${base}/${binding}/projects`, `GET ${base}/${binding}/access`, `PUT ${base}/${binding}/access`, `DELETE ${base}/${binding}`,
    ])
  } finally {
    globalThis.fetch = originalFetch
    if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor)
    else Reflect.deleteProperty(globalThis, 'window')
    if (locationDescriptor) Object.defineProperty(globalThis, 'location', locationDescriptor)
    else Reflect.deleteProperty(globalThis, 'location')
  }
})
