import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workspaceBindingQueryKey, workspaceQueryKey } from './projectWorkspace.ts'

test('a task workspace cache never aliases the same filename or path on a different Computer or checkout', () => {
  const binding = {
    path: '/workspace',
    workspaceId: 'one',
    computer: { ownerId: 'owner', deviceId: 'mac' },
  }
  const mac = workspaceBindingQueryKey('team', 'task', binding)
  const linux = workspaceBindingQueryKey('team', 'task', {
    ...binding,
    computer: { ...binding.computer, deviceId: 'linux' },
  })
  const moved = workspaceBindingQueryKey('team', 'task', { ...binding, workspaceId: 'two' })

  assert.notDeepEqual(mac, linux)
  assert.notDeepEqual(mac, moved)
  assert.notDeepEqual(mac, workspaceBindingQueryKey('team', 'task', { ...binding, path: '/other' }))
  assert.deepEqual(mac.slice(0, 3), workspaceQueryKey('team', 'task'))
})
