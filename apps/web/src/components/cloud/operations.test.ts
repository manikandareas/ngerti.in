import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cloudChanging } from '../../api/cloud-operation.ts'

import { operationReason, sessionOperations, setupDeadline, takingLong } from './operations.ts'

import type { CloudOperation } from '../../api/cloud-operation'

const op = (patch: Partial<CloudOperation> = {}): CloudOperation => ({
  id: 'a',
  state: 'preparing',
  source: 'chat',
  sessionId: 'channel',
  ref: 'NG-1',
  createdAt: '2026-01-01T00:00:00Z',
  deadline: '2026-01-01T00:10:00Z',
  notify: false,
  reason: null,
  canCancel: true,
  ...patch,
})
const here = { chatId: 'channel', taskId: 'session' }

test('a conversation shows its own requests only', () => {
  const task = op({ id: 'task', source: 'task', sessionId: 'session' })
  const foreign = [
    op({ sessionId: 'other' }),
    op({ sessionId: null }),
    op({ source: 'task' }),
    op({ source: 'routine' }),
    op({ source: 'manual' }),
  ]

  assert.deepEqual(sessionOperations([...foreign, op(), task], here), [op(), task])
  assert.deepEqual(sessionOperations([op({ sessionId: null })], {}), [])
  assert.deepEqual(sessionOperations(undefined, here), [])
})

test('live requests come first, then only how the latest one ended', () => {
  const failed = op({ id: 'failed', state: 'failed' })
  const later = op({ id: 'later', createdAt: '2026-01-01T00:01:00Z' })

  assert.deepEqual(sessionOperations([later, failed, op()], here), [op(), later])
  assert.deepEqual(sessionOperations([failed], here), [failed])
  assert.deepEqual(sessionOperations([{ ...later, state: 'completed' }, failed], here), [])
})

test('the notice is offered after 30 seconds of waiting', () => {
  assert.equal(takingLong(op(), '2026-01-01T00:00:29Z'), false)
  assert.equal(takingLong(op(), '2026-01-01T00:00:30Z'), true)
  assert.equal(takingLong(op({ state: 'queued' }), '2026-01-01T00:00:30Z'), true)
  assert.equal(takingLong(op({ state: 'running' }), '2026-01-01T00:05:00Z'), false)
  assert.equal(setupDeadline(op(), '2026-01-01T00:05:00Z'), op().deadline)
  assert.equal(setupDeadline(op(), '2026-01-01T00:10:00Z'), undefined)
})

test('an unknown reason code is never shown', () => {
  assert.equal(operationReason(op({ reason: 'supplier_exploded' })), undefined)
  assert.doesNotMatch(
    operationReason(op({ state: 'failed', reason: 'constructor' })) ?? '',
    /constructor/,
  )
  assert.equal(operationReason(op({ reason: 'managed_ai_exhausted' })), 'AI credits ran out.')
})

test('usage refreshes quickly only while something is changing', () => {
  assert.equal(cloudChanging(), false)
  assert.equal(cloudChanging({ computer: { state: 'running' }, operations: [] }), false)
  assert.equal(cloudChanging({ computer: { state: 'pausing' } }), true)
  assert.equal(cloudChanging({ computer: null, operations: [op({ state: 'reconciling' })] }), true)
  assert.equal(cloudChanging({ computer: null, operations: [op({ state: 'canceled' })] }), false)
})
