import { expect, test } from 'bun:test'

import { answerPermissionRequest } from './openab-acp-permission'

import type { OpenAbPermissionRequest } from './acp-permissions'

test.each([
  ['missing', undefined, undefined],
  ['a number', { 'dev.openab/permissionWaitSecs': 900 }, 900_000],
  ['a string', { 'dev.openab/permissionWaitSecs': '900' }, undefined],
])('the wait a runtime offers is read only as a number: %s', async (_case, meta, waitMs) => {
  let received: OpenAbPermissionRequest | undefined

  await answerPermissionRequest({
    params: {
      sessionId: 'sess_1',
      toolCall: { toolCallId: 'tool-1', title: 'Run command' },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      ...(meta ? { _meta: meta } : {}),
    },
    targets: [],
    sessionFallback: () => async (request) => {
      received = request

      return { outcome: { outcome: 'cancelled' } }
    },
    send: () => undefined,
  })

  expect(received?.toolCall.toolCallId).toBe('tool-1')
  expect(received?.waitMs).toBe(waitMs)
})
