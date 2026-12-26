import { GRID, renderPixels, samplePose } from '../../../packages/pixel-avatar/engine'
import { resolvePixelAvatar } from '../../../packages/pixel-avatar/recipe'
import { rgba } from '../src/kit/pixels'

// Use the same still pose and RGBA pixels as the native reduced-motion path.
const cache = new Map()
export function stillFace(recipe, size) {
  const key = recipe + size
  if (!cache.has(key)) {
    const pixels = rgba(renderPixels(resolvePixelAvatar(recipe), samplePose('still', 0)))
    const grid = document.createElement('canvas')
    grid.width = grid.height = GRID
    grid.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), GRID), 0, 0)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    context.imageSmoothingEnabled = false
    context.drawImage(grid, 0, 0, size, size)
    cache.set(key, canvas.toDataURL())
  }
  return cache.get(key)
}
export const CRISP = {}
export const frame = () => null
export const everyFrame = () => {}
