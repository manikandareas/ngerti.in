import { expect, test } from 'bun:test'

import { localRuntimeId } from '../devices/local-runtime/address'

import { assertProjectRuntime, runtimeMatchesProjectComputer } from './computer'

const computer = { ownerId: 'owner-1', deviceId: 'mac-1' }

test('matches legacy local_* runtime IDs against project computer', () => {
  expect(
    runtimeMatchesProjectComputer(
      localRuntimeId({ userId: 'owner-1', deviceId: 'mac-1', provider: 'codex' }),
      computer,
    ),
  ).toBe(true)
  expect(
    runtimeMatchesProjectComputer(
      localRuntimeId({ userId: 'owner-2', deviceId: 'mac-1', provider: 'codex' }),
      computer,
    ),
  ).toBe(false)
})

test('matches structured runtime references against project computer', () => {
  expect(
    runtimeMatchesProjectComputer(
      { ref: { ownerId: 'owner-1', deviceId: 'mac-1' } },
      computer,
    ),
  ).toBe(true)
  expect(
    runtimeMatchesProjectComputer(
      { local: { ownerUserId: 'owner-1', deviceId: 'mac-1' } },
      computer,
    ),
  ).toBe(true)
  expect(
    runtimeMatchesProjectComputer(
      { ownerId: 'owner-1', deviceId: 'other-device' },
      computer,
    ),
  ).toBe(false)
})

test('assertProjectRuntime rejects mismatched computer references with 409', () => {
  expect(() =>
    assertProjectRuntime(
      { kind: 'folder', path: '/repo', runtimeId: 'local_owner-1_mac-1', computer },
      { ref: { ownerId: 'owner-1', deviceId: 'mac-2' } },
    ),
  ).toThrow(/project computer/i)
})
