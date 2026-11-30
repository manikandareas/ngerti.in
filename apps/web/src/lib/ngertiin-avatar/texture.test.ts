import assert from 'node:assert/strict'
import test from 'node:test'

import { createAvatar } from './config.ts'
import { loadFurTexture } from './texture.ts'

test('offscreen avatar textures do not rasterize, while visible consumers share one surface', async () => {
  const keys = ['Image', 'document', 'FileReader', 'createImageBitmap'] as const
  const original = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  let decodes = 0
  let draws = 0
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: () => draws++ }),
    toBlob: (done: (blob: Blob) => void) => done(new Blob(['fixture'], { type: 'image/png' })),
  }
  class ImageFixture {
    src = ''
    decode() { decodes++; return Promise.resolve() }
  }
  class ReaderFixture {
    result = 'data:image/png;base64,fixture'
    onload?: () => void
    readAsDataURL() { this.onload?.() }
  }
  for (const [key, value] of Object.entries({
    Image: ImageFixture,
    document: { createElement: () => canvas },
    FileReader: ReaderFixture,
    createImageBitmap: undefined,
  })) Object.defineProperty(globalThis, key, { configurable: true, value })

  try {
    const hidden = new AbortController()
    const cancelled = loadFurTexture(createAvatar('hidden-fixture'), 256, hidden.signal)
    hidden.abort()
    await assert.rejects(cancelled, { name: 'AbortError' })
    assert.equal(decodes, 0)
    assert.equal(draws, 0)

    const config = createAvatar('shared-fixture')
    const removed = new AbortController()
    const visible = new AbortController()
    const first = loadFurTexture(config, 256, removed.signal)
    const second = loadFurTexture(config, 256, visible.signal)
    removed.abort()
    await Promise.all([first, second])
    assert.equal(await loadFurTexture(config, 256), 'data:image/png;base64,fixture')
    assert.equal(decodes, 1)
    assert.equal(draws, 1)
    assert.deepEqual([canvas.width, canvas.height], [0, 0])
  } finally {
    for (const key of keys) {
      const descriptor = original.get(key)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
