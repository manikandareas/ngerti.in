import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseAtlasError } from './api/errors.ts'
import { workspaceTeam } from './workspace-team.ts'

test('workspace Team settings use the upstream methods and payloads', async () => {
  const originalFetch = globalThis.fetch
  const calls: unknown[] = []
  const team = '/_workspace/teams/workspace-a'

  globalThis.fetch = (async (input, init) => {
    const body =
      init?.body instanceof Blob
        ? { type: init.body.type, bytes: [...new Uint8Array(await init.body.arrayBuffer())] }
        : init?.body
          ? JSON.parse(String(init.body))
          : undefined

    calls.push([input, init?.method, body])
    if (String(input).endsWith('/resend'))
      return Response.json({ invitation: { id: 'invite-a' }, emailSent: false })

    return new Response(null, { status: 204 })
  }) as typeof fetch

  try {
    await workspaceTeam.atlasUpdateTeam('workspace-a', { name: 'Release Team' })
    await workspaceTeam.atlasSetTeamAvatar('workspace-a', Uint8Array.of(0x08, 0xfe))
    await workspaceTeam.atlasSetTeamAvatar('workspace-a', null)
    await workspaceTeam.atlasSetTeamEmailDomainDiscovery('workspace-a', false)
    await workspaceTeam.atlasSetTeamAgentRuntime('workspace-a', 'codex')
    const result = await workspaceTeam.atlasResendTeamInvitation('workspace-a', 'invite-a')

    await workspaceTeam.atlasPutRuntimeFallback('workspace-a', 'local_a_b_codex', null)
    await workspaceTeam.atlasPutHomeLayout('workspace-a', 'personal', null)
    await workspaceTeam.atlasLeaveTeam('workspace-a')
    await workspaceTeam.atlasDeleteTeam('workspace-a')
    await workspaceTeam.atlasGetSidebarFavorites('workspace-a')
    await workspaceTeam.atlasGetHomeLayout('workspace-a')
    await workspaceTeam.atlasGetRuntimeFallback('workspace-a')
    await workspaceTeam.atlasGetTeamActivity('workspace-a', '7d')
    await workspaceTeam.atlasGetAgentStats('workspace-a', {
      range: '1d',
      scope: 'me',
      timeZone: 'Asia/Makassar',
    })
    await workspaceTeam.atlasQueryTeamUsage('workspace-a', {
      from: '2026-11-20',
      to: '2026-11-21',
      groupBy: 'model',
    })

    assert.equal(result.emailSent, false)
    assert.deepEqual(calls, [
      [team, 'PATCH', { name: 'Release Team' }],
      [`${team}/avatar`, 'PUT', { type: 'application/octet-stream', bytes: [8, 254] }],
      [`${team}/avatar`, 'DELETE', undefined],
      [`${team}/allowed-email-domains`, 'PUT', { enabled: false }],
      [`${team}/agent-runtime`, 'PUT', { runtime: 'codex' }],
      [`${team}/invitations/invite-a/resend`, 'POST', undefined],
      [`${team}/runtime-fallbacks/local_a_b_codex`, 'PUT', { fallbackRuntimeId: null }],
      [`${team}/home-layout/personal`, 'PUT', { layout: null }],
      [`${team}/leave`, 'POST', undefined],
      [team, 'DELETE', undefined],
      [`${team}/favorites`, 'GET', undefined],
      [`${team}/home-layout`, 'GET', undefined],
      [`${team}/runtime-fallbacks`, 'GET', undefined],
      [`${team}/agent-activity?range=7d`, 'GET', undefined],
      [`${team}/agent-stats?range=1d&scope=me&timeZone=Asia%2FMakassar`, 'GET', undefined],
      [`${team}/usage/query?from=2026-11-20&to=2026-11-21&groupBy=model`, 'GET', undefined],
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('workspace Favorites writes keep the revision and the server conflict snapshot', async () => {
  const originalFetch = globalThis.fetch
  const entries = [{ label: 'Release Bot', href: '/agent/release' }]
  const current = { revision: 4, entries: [], updatedAt: '2026-11-21T00:00:00Z' }

  globalThis.fetch = (async (input, init) => {
    assert.equal(input, '/_workspace/teams/workspace-a/favorites')
    assert.equal(init?.method, 'PUT')
    assert.deepEqual(JSON.parse(String(init?.body)), { entries, expectedRevision: 3 })

    return Response.json(
      {
        error: {
          code: 'sidebar_favorites_changed',
          message: 'Favorites changed',
          details: current,
        },
      },
      { status: 409 },
    )
  }) as typeof fetch

  try {
    await assert.rejects(
      workspaceTeam.atlasPutSidebarFavorites('workspace-a', entries, 3),
      (error) => {
        assert.deepEqual(parseAtlasError(error), {
          code: 'sidebar_favorites_changed',
          message: 'Favorites changed',
          details: current,
        })

        return true
      },
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
