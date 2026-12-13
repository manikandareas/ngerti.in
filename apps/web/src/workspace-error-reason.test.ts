import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workspaceErrorReason } from './workspace-error-reason.ts'

test('workspace cancellation preserves existing errors and supplies an abort error for a non-Error reason', () => {
  const existing = new DOMException('AccountChangedError', 'AbortError')

  assert.equal(workspaceErrorReason(existing, true), existing)
  const error = workspaceErrorReason('cancelled', true)

  assert.equal(error.name, 'AbortError')
  assert.equal(error.message, 'cancelled')
  assert.ok(workspaceErrorReason(null) instanceof Error)
})
