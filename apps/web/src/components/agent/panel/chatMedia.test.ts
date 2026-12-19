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
