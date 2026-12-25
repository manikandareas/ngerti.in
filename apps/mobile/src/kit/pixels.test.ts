import { pixelShapes, renderPixels, samplePose } from '../../../../packages/pixel-avatar/engine'
import { resolvePixelAvatar } from '../../../../packages/pixel-avatar/recipe'

import { rgba } from './pixels'

test('hex becomes opaque bytes and empty stays clear', () => {
  expect([...rgba(['#ff8f8f', null, '#0a0'])]).toEqual([
    255, 143, 143, 255, 0, 0, 0, 0, 0, 170, 0, 255,
  ])
})

test('every shape, also while working, uses only colours this reads', () => {
  for (const shape of Object.keys(pixelShapes))
    for (const loading of [false, true]) {
      const avatar = { ...resolvePixelAvatar(shape), shape: shape as keyof typeof pixelShapes }
      const pixels = renderPixels(avatar, samplePose('idle', 1300, 0, -1, loading))

      expect(pixels.filter((color) => color && !/^#([\da-f]{3}|[\da-f]{6})$/i.test(color))).toEqual(
        [],
      )
    }
})
