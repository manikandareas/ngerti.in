import assert from 'node:assert/strict'
import test from 'node:test'

import { createWorkspaceNotificationCenter } from './workspace-notification-center.ts'

import type { WorkspaceNotice } from './workspace-notification-center.ts'

const notice = (sessionId: string, messageId?: string): WorkspaceNotice => ({
  title: 'Agent update', body: 'Ready', sessionId, teamId: 'team-1', ...(messageId ? { messageId } : {}),
})

test('new mentions are deduplicated, focused windows are quiet, and a click opens its original conversation', () => {
  let focused = true
  const shown: Array<{ notice: WorkspaceNotice; click: () => void; close: () => void }> = []
  const activated: WorkspaceNotice[] = []
  const center = createWorkspaceNotificationCenter({
    focused: () => focused,
    system(item, click, closed) {
      const handle = { notice: item, click, close: closed }
      shown.push(handle)
      return handle
    },
    fallback() { assert.fail('system notification available') },
    activate(item) { activated.push(item) },
  })
  center.notify(notice('focused', 'm1'))
  focused = false
  center.notify(notice('focused', 'm1'))
  center.notify(notice('group-chat', 'm2'))
  center.notify(notice('group-chat', 'm2'))
  assert.equal(shown.length, 1)
  shown[0]!.click()
  assert.deepEqual(activated, [notice('group-chat', 'm2')])
  center.close()
  shown[0]!.click()
  assert.equal(activated.length, 1)
})

test('unavailable system notices are deferred until focus and keep only the latest per conversation', () => {
  let focused = false
  const shown: WorkspaceNotice[] = []
  const actions: (() => void)[] = []
  const activated: string[] = []
  const center = createWorkspaceNotificationCenter({
    focused: () => focused,
    system: () => null,
    fallback(item, click) { shown.push(item); actions.push(click) },
    activate(item) { activated.push(item.sessionId) },
  })
  center.notify({ ...notice('group'), body: 'Earlier' })
  center.notify({ ...notice('group'), body: 'x'.repeat(1000) })
  center.notify(notice('task'))
  center.flush()
  assert.deepEqual(shown, [])
  focused = true
  center.flush()
  assert.deepEqual(shown.map(({ sessionId, body }) => [sessionId, body.length]), [['group', 500], ['task', 5]])
  actions[1]!()
  assert.deepEqual(activated, ['task'])
  center.flush()
  assert.equal(shown.length, 2)
  center.close()
  actions[0]!()
  assert.deepEqual(activated, ['task'])
})

test('background notification retention is bounded, and closing the account releases outstanding handles', () => {
  let closes = 0
  const center = createWorkspaceNotificationCenter({
    focused: () => false,
    system: () => ({ close() { closes++ } }),
    fallback() {}, activate() {},
  })
  for (let i = 0; i < 60; i++) center.notify(notice(`task-${i}`))
  assert.equal(closes, 10)
  center.close()
  assert.equal(closes, 60)
  center.notify(notice('late'))
  assert.equal(closes, 60)
})
