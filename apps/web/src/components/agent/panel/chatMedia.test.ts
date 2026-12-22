import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { ChatMedia } from './chatMedia.ts'

test('ChatMedia remembers row heights with a bounded LRU cache', () => {
  const media = new ChatMedia()

  media.rememberRowHeight('row-1', 120)
  media.rememberRowHeight('row-2', 410)
  assert.equal(media.rowHeights.get('row-1'), 120)
  assert.equal(media.rowHeights.get('row-2'), 410)

  // Invalid heights are ignored.
  media.rememberRowHeight('row-1', 0)
  media.rememberRowHeight('row-1', Number.NaN)
  assert.equal(media.rowHeights.get('row-1'), 120)
})

test('ChatMedia tracks one-shot mount animation ids without replaying', () => {
  const media = new ChatMedia()

  assert.equal(media.hasAnimated('post-1'), false)
  media.markAnimated('post-1')
  assert.equal(media.hasAnimated('post-1'), true)
})

test('ChatMedia poster subscribers are registered and cleaned up', () => {
  const media = new ChatMedia()
  let notified = 0
  const unsubscribe = media.subscribePoster('/_workspace/file-bytes/demo#poster', () => {
    notified += 1
  })

  unsubscribe()
  assert.equal(notified, 0)
})

test('ChatMedia asks once for a missing group and retries a failure only on demand', async () => {
  const SENTINEL = '__ATLAS_API_ERROR__'
  let code = 'transfer_not_found'
  let asked = 0
  const previous = Reflect.get(globalThis, 'window')

  Reflect.set(globalThis, 'window', {
    api: {
      fileTransferResolve: async () => {
        asked += 1
        throw new Error(SENTINEL + JSON.stringify({ message: 'no', code }))
      },
    },
  })
  try {
    const media = new ChatMedia()
    const gone = { teamId: 't', groupId: 'g', channelId: 'c' }

    await assert.rejects(media.resolve(gone))
    await assert.rejects(media.resolve(gone))
    assert.equal(asked, 1)
    assert.equal(media.peekFailure(gone)?.kind, 'gone')
    // Another chat's file is its own question.
    assert.equal(media.peekFailure({ ...gone, channelId: 'other' }), undefined)

    code = 'internal_error'
    const flaky = { ...gone, groupId: 'h' }

    await assert.rejects(media.resolve(flaky))
    await assert.rejects(media.resolve(flaky))
    assert.equal(asked, 2)
    assert.equal(media.peekFailure(flaky)?.kind, 'error')
    await assert.rejects(media.resolve(flaky, true))
    assert.equal(asked, 3)
  } finally {
    Reflect.set(globalThis, 'window', previous)
  }
})
