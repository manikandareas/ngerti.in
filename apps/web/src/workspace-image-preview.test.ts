import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceImagePreview } from './workspace-image-preview.ts'

test('composer preview uses a bounded thumbnail and releases its bitmap and canvas', async () => {
  const originals = new Map(['document', 'createImageBitmap', 'FileReader'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  let decodes = 0
  let closed = 0
  let failCanvas = false
  const file = new File([Uint8Array.of(1, 2, 3)], 'diagram.png', { type: 'image/png' })
  const bitmap = { close: () => { closed++ } }
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: (image: unknown, x: number, y: number, width: number, height: number) => {
      assert.equal(image, bitmap)
      assert.deepEqual([x, y, width, height], [0, 0, 256, 256])
    } }),
    toDataURL: () => {
      assert.deepEqual([canvas.width, canvas.height], [256, 256])
      if (failCanvas) throw new Error('Fixture encoding failed')

      return 'data:image/webp;base64,thumb'
    },
  }

  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } })
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async (input: File, options: ImageBitmapOptions) => {
    decodes++
    assert.equal(input, file)
    assert.deepEqual([options.resizeWidth, options.resizeHeight], [256, 256])

    return bitmap
  } })
  Object.defineProperty(globalThis, 'FileReader', { configurable: true, value: undefined })

  try {
    assert.equal(await workspaceImagePreview(file), 'data:image/webp;base64,thumb')
    assert.equal(closed, 1)
    assert.deepEqual([canvas.width, canvas.height], [0, 0])
    assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [1, 2, 3])
    assert.equal(await workspaceImagePreview({ type: 'image/png', size: 16 * 1024 * 1024 + 1 } as File), null)
    assert.equal(decodes, 1)
    failCanvas = true
    assert.equal(await workspaceImagePreview(file), null)
    assert.equal(closed, 2)
    assert.deepEqual([canvas.width, canvas.height], [0, 0])
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

test('without bitmap decoding, only small images are read into data URLs', async () => {
  const originals = new Map(['createImageBitmap', 'FileReader'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  let reads = 0

  class FixtureReader {
    result = 'data:image/png;base64,small'
    onload?: () => void
    readAsDataURL() { reads++; this.onload?.() }
  }
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: undefined })
  Object.defineProperty(globalThis, 'FileReader', { configurable: true, value: FixtureReader })
  try {
    assert.equal(await workspaceImagePreview(new File(['small'], 'small.png', { type: 'image/png' })), 'data:image/png;base64,small')
    assert.equal(await workspaceImagePreview({ type: 'image/png', size: 256 * 1024 + 1 } as File), null)
    assert.equal(reads, 1)
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
