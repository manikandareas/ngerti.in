import { expect, test } from 'bun:test'
import { assertExpectedWorkspace } from './task-binding'
import type { TaskCheckout } from './task-binding'
import { expectedWorkspaceInput } from './contracts'

test('a previously opened workspace cannot address a different device, path or checkout identity', () => {
  const checkout: TaskCheckout = {
    sessionId: 'task',
    runtimeId: 'runtime',
    path: '/workspace',
    repositoryRoot: '/workspace',
    computer: { ownerId: 'owner', deviceId: 'mac' },
    workspaceId: 'a'.repeat(64),
  }
  const expected = expectedWorkspaceInput.parse({
    path: checkout.path,
    computer: checkout.computer,
    workspaceId: checkout.workspaceId,
  })

  expect(() => assertExpectedWorkspace(checkout, expected)).not.toThrow()
  for (const other of [
    { ...expected, path: '/other' },
    { ...expected, workspaceId: 'b'.repeat(64) },
    { ...expected, computer: { ...expected.computer, deviceId: 'linux' } },
  ])
    expect(() => assertExpectedWorkspace(checkout, other)).toThrow('task workspace changed')
})
