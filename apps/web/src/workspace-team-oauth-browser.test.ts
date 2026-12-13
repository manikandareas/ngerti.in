import assert from 'node:assert/strict'
import test from 'node:test'

test('a PostHog browser return completes the connection and identifies its project settings', async () => {
  const names = ['window', 'location', 'sessionStorage', 'history'] as const
  const saved = new Map(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
  const originalFetch = globalThis.fetch
  const teamId = '0123456789abcdef01234567'
  const bindingId = 'a'.repeat(24)
  const state = 'b'.repeat(48)
  let cleared = false
  let historyReplaced = false
  const values = {
    window: {},
    location: { hash: `#team-connector?provider=posthog&state=${state}&code=fixture`, pathname: '/', search: '' },
    sessionStorage: {
      getItem: () => JSON.stringify({ provider: 'posthog', state, teamId }),
      removeItem: () => { cleared = true },
    },
    history: { state: null, replaceState: () => { historyReplaced = true } },
  }

  for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { configurable: true, value })
  globalThis.fetch = (async (url, init) => {
    assert.equal(url, `/_workspace/teams/${teamId}/connector-oauth/${state}/complete`)
    assert.deepEqual(JSON.parse(String(init?.body)), { code: 'fixture' })

    return Response.json({ binding_id: bindingId, team_id: teamId, account_name: 'Fixture' })
  }) as typeof fetch
  try {
    const { onWorkspaceTeamOAuth } = await import('./workspace-team-oauth.ts?posthog-web')
    const result = await new Promise((resolve) => { onWorkspaceTeamOAuth(resolve) })

    assert.deepEqual(result, { name: 'Fixture', provider: 'posthog', bindingId, teamId })
    assert.equal(cleared, true)
    assert.equal(historyReplaced, true)
  } finally {
    globalThis.fetch = originalFetch
    for (const name of names) {
      const descriptor = saved.get(name)

      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
})
