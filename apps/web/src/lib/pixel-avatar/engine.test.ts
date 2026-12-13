import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  GRID,
  pixelAnimations,
  pixelShapes,
  randomPixelAvatar,
  renderPixels,
  samplePose,
} from './engine.ts'

test('every shape and animation renders a visible body that fits the grid', () => {
  for (const shape of Object.keys(pixelShapes) as (keyof typeof pixelShapes)[])
    for (const animation of Object.keys(pixelAnimations) as (keyof typeof pixelAnimations)[])
      for (const t of [0, 300, 900, 1700]) {
        const avatar = { ...randomPixelAvatar('test'), shape, animation }
        const px = renderPixels(avatar, samplePose(animation, t))

        assert.equal(px.length, GRID * GRID)
        assert.ok(px.filter(Boolean).length > 120, `${shape}/${animation} too small`)
      }
})

test('same seed gives the same avatar', () => {
  assert.deepEqual(randomPixelAvatar('wren'), randomPixelAvatar('wren'))
})

test('a render is left-right symmetric for symmetric shapes without accessories', () => {
  const avatar = {
    ...randomPixelAvatar('s'),
    shape: 'round' as const,
    face: 'dot' as const,
    accessory: 'none' as const,
    outline: false,
  }
  const px = renderPixels(avatar, samplePose('still', 0))
  const filled = (x: number, y: number) => px[y * GRID + x] !== null

  for (let y = 0; y < GRID; y++) {
    const row = [...Array(GRID).keys()].filter((x) => filled(x, y))

    if (row.length)
      assert.ok(Math.abs(row[0]! + row.at(-1)! - (GRID - 1)) <= 1, `row ${y} off-center`)
  }
})

test('loading powers up with a flickering golden aura', () => {
  const avatar = {
    ...randomPixelAvatar('l'),
    animation: 'still' as const,
    accessory: 'none' as const,
  }
  const frames = [0, 120, 240, 360].map((t) =>
    renderPixels(avatar, samplePose('still', t, 0, -1, true)).join(),
  )

  assert.ok(new Set(frames).size > 2)
  assert.ok(renderPixels(avatar, samplePose('still', 0, 0, -1, true)).includes('#ffe55c'))
})

test('versioned recipe round-trips all visual fields and keeps legacy identities deterministic', async () => {
  const { encodePixelAvatar, parsePixelAvatar, resolvePixelAvatar } =
    await import('../../../../../packages/pixel-avatar/recipe.ts')
  const avatar = {
    ...randomPixelAvatar('agent-1'),
    shape: 'cat' as const,
    accessory: 'halo' as const,
    color: 'mint' as const,
    outline: true,
  }
  const value = encodePixelAvatar(avatar)

  assert.deepEqual(parsePixelAvatar(value), avatar)
  assert.deepEqual(resolvePixelAvatar('07-ada.svg'), resolvePixelAvatar('07-ada'))
  assert.equal(parsePixelAvatar(value.replace(':cat:', ':constructor:')), null)
  assert.equal(parsePixelAvatar(value + ':extra'), null)
})
