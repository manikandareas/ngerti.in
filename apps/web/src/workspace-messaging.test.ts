import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceMessaging as messaging } from './workspace-messaging.ts'

const team = '0123456789abcdef01234567'
const slack = `/_workspace/teams/${team}/slack-installations`
const discord = `/_workspace/teams/${team}/discord-installations`

test('Slack and Discord inventory and mapping requests preserve the upstream contracts', async () => {
  const originalFetch = globalThis.fetch
  const channel = { slackWorkspaceId: 'T1', slackChannelId: 'C1', enabled: true }
  const user = { slackWorkspaceId: 'T1', slackUserId: 'U1' }
  const member = { ...user, ngertiinUserId: 'member' }
  const connection = { configured: true, installation: null, channels: [], linkedDiscordUserId: null }
  const calls: [string, unknown][] = []

  globalThis.fetch = (async (url, init) => {
    const key = `${init?.method} ${url}`

    calls.push([key, typeof init?.body === 'string' ? JSON.parse(init.body) : undefined])
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    if (url === discord) return Response.json(connection)
    if (String(url).startsWith('/_workspace/slack/mappings'))
      return Response.json(init?.method === 'PUT' ? { mapping: channel } : { mappings: [channel] })
    if (String(url).startsWith('/_workspace/slack/user-mappings'))
      return Response.json(init?.method === 'PUT' || String(url).includes('/me?') ? { mapping: member } : { mappings: [member] })

    return Response.json({ fixture: true })
  }) as typeof fetch
  try {
    await messaging.atlasGetSlackConnectionStatus(team)
    await messaging.atlasGetSlackInstallation(team)
    await messaging.atlasListSlackChannels(team)
    assert.deepEqual(await messaging.atlasListSlackChannelMappings(team), [channel])
    assert.deepEqual(await messaging.atlasUpsertSlackChannelMapping(team, channel), channel)
    await messaging.atlasDeleteSlackChannelMapping(team, 'T1', 'C1')
    assert.deepEqual(await messaging.atlasGetMySlackUserMapping(team), member)
    assert.deepEqual(await messaging.atlasLinkMySlackUser(team, user), member)
    assert.deepEqual(await messaging.atlasListSlackUserMappings(team), [member])
    assert.deepEqual(await messaging.atlasUpsertSlackUserMapping(team, member), member)
    await messaging.atlasDeleteSlackUserMapping(team, 'T1', 'U1')
    await messaging.atlasDisconnectSlack(team)
    assert.deepEqual(await messaging.atlasGetDiscordConnection(team), connection)
    await messaging.atlasDisconnectDiscord(team)
    assert.deepEqual(calls, [
      [`GET ${slack}/status`, undefined],
      [`GET ${slack}`, undefined],
      [`GET ${slack}/channels`, undefined],
      [`GET /_workspace/slack/mappings?teamId=${team}`, undefined],
      ['PUT /_workspace/slack/mappings', { teamId: team, ...channel }],
      [`DELETE /_workspace/slack/mappings/T1/C1?teamId=${team}`, undefined],
      [`GET /_workspace/slack/user-mappings/me?teamId=${team}`, undefined],
      ['PUT /_workspace/slack/user-mappings/self', { teamId: team, ...user }],
      [`GET /_workspace/slack/user-mappings?teamId=${team}`, undefined],
      ['PUT /_workspace/slack/user-mappings', { teamId: team, ...member }],
      [`DELETE /_workspace/slack/user-mappings/T1/U1?teamId=${team}`, undefined],
      [`DELETE ${slack}`, undefined],
      [`GET ${discord}`, undefined],
      [`DELETE ${discord}`, undefined],
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('messaging connectors finish an authorized desktop flow and report a declined completion', async () => {
  const originalFetch = globalThis.fetch
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const origin = 'http://127.0.0.1:9000'
  const state = 'b'.repeat(48)

  Object.defineProperty(globalThis, 'window', { configurable: true, value: { ngertiinDesktop: {} } })
  Object.defineProperty(globalThis, 'location', {
    configurable: true, value: { origin, hostname: '127.0.0.1' },
  })
  const calls: string[] = []
  let provider = ''
  let declined = false

  globalThis.fetch = (async (url, init) => {
    const path = String(url)
    const method = init?.method

    calls.push(`${method} ${path}`)
    if (path.endsWith('/start-oauth') || path.endsWith('/start-link')) {
      provider = path.startsWith(slack) ? 'slack' : 'discord'
      assert.deepEqual(JSON.parse(String(init?.body)), { workspaceReturn: { kind: 'desktop', origin } })

      return Response.json({ authorizeUrl: 'https://example.test/authorize', state })
    }
    if (path === '/_desktop/personal-credential/authorize') {
      assert.deepEqual(JSON.parse(String(init?.body)), { provider, state, authorizeUrl: 'https://example.test/authorize' })

      return Response.json({ provider, state, code: 'fixture' })
    }
    if (method === 'DELETE') return new Response(null, { status: 204 })
    assert.equal(path, `/_workspace/teams/${team}/connector-oauth/${state}/complete`)
    assert.deepEqual(JSON.parse(String(init?.body)), { code: 'fixture' })

    return Response.json(declined ? { error: 'installation_changed' } : { team_id: team, binding_id: 'fixture' })
  }) as typeof fetch
  try {
    await messaging.atlasStartSlackInstall(team)
    await messaging.atlasStartDiscordInstall(team)
    await messaging.atlasStartDiscordLink(team)
    declined = true
    await assert.rejects(messaging.atlasStartDiscordLink(team), /installation_changed/)
    assert.deepEqual(calls, [
      ...[`${slack}/start-oauth`, `${discord}/start-oauth`, `${discord}/start-link`, `${discord}/start-link`].flatMap((path) => [
        `POST ${path}`, 'POST /_desktop/personal-credential/authorize',
        `POST /_workspace/teams/${team}/connector-oauth/${state}/complete`,
      ]),
      `DELETE ${discord}/oauth/${state}`,
    ])
  } finally {
    globalThis.fetch = originalFetch
    if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor)
    else Reflect.deleteProperty(globalThis, 'window')
    if (locationDescriptor) Object.defineProperty(globalThis, 'location', locationDescriptor)
    else Reflect.deleteProperty(globalThis, 'location')
  }
})
