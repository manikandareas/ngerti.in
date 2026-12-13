import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceAccountSettings } from './workspace-account-settings.ts'

test('profile and signed-in devices use the upstream workspace contracts', async () => {
  const originalFetch = globalThis.fetch
  const user = { id: 'owner', email: 'owner@example.test', name: 'Owner', username: 'owner' }
  const input = { name: 'Updated', username: 'owner', avatarURL: '' }
  const session = { id: '0123456789abcdef01234567', current: false }
  const calls: unknown[][] = []

  globalThis.fetch = (async (path, init) => {
    assert.equal(new Headers(init?.headers).get('x-ngertiin-client'), 'workspace')
    const body = init?.body

    calls.push([
      path,
      init?.method,
      body instanceof Blob
        ? { type: body.type, bytes: [...new Uint8Array(await body.arrayBuffer())] }
        : typeof body === 'string'
          ? JSON.parse(body)
          : undefined,
    ])
    if (path === '/_workspace/auth/sessions')
      return Response.json(init?.method === 'DELETE' ? { revoked: 2 } : { sessions: [session] })
    if (String(path).startsWith('/_workspace/auth/sessions/'))
      return new Response(null, { status: 204 })

    return Response.json(user)
  }) as typeof fetch

  try {
    assert.deepEqual(await workspaceAccountSettings.authUpdateProfile(input), user)
    assert.deepEqual(await workspaceAccountSettings.authUploadAvatar(new Uint8Array([8, 254])), user)
    assert.deepEqual(await workspaceAccountSettings.authRemoveAvatar(), user)
    assert.deepEqual(await workspaceAccountSettings.atlasListSignInSessions(), [session])
    await workspaceAccountSettings.atlasSignOutSession(session.id)
    assert.equal(await workspaceAccountSettings.atlasSignOutOtherSessions(), 2)
    assert.deepEqual(calls, [
      ['/_workspace/auth/me', 'PATCH', input],
      ['/_workspace/auth/me/avatar', 'PUT', { type: 'application/octet-stream', bytes: [8, 254] }],
      ['/_workspace/auth/me/avatar', 'DELETE', undefined],
      ['/_workspace/auth/sessions', 'GET', undefined],
      [`/_workspace/auth/sessions/${session.id}`, 'DELETE', undefined],
      ['/_workspace/auth/sessions', 'DELETE', undefined],
    ])
    globalThis.fetch = (async () => Response.json({ id: 'owner' })) as typeof fetch
    await assert.rejects(workspaceAccountSettings.authRemoveAvatar(), /Malformed profile response/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
