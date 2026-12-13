export * from '../../../../../packages/pixel-avatar/engine.ts'

import { GRID } from '../../../../../packages/pixel-avatar/engine.ts'

const buffers = new WeakMap<CanvasRenderingContext2D, ImageData>()
const rgbColors = new Map<string, number>()

/** Paints a frame onto a GRID×GRID canvas; css `image-rendering: pixelated` scales it up. */
export function paint(ctx: CanvasRenderingContext2D, pixels: (string | null)[], scale = 1) {
  if (scale === 1) {
    let image = buffers.get(ctx)

    if (!image) {
      image = ctx.createImageData(GRID, GRID)
      buffers.set(ctx, image)
    }
    image.data.fill(0)
    const data = image.data

    pixels.forEach((color, i) => {
      if (!color) return
      let rgb = rgbColors.get(color)

      if (rgb === undefined) {
        rgb = parseInt(color.slice(1), 16)
        rgbColors.set(color, rgb)
      }
      const offset = i * 4

      data[offset] = (rgb >> 16) & 255
      data[offset + 1] = (rgb >> 8) & 255
      data[offset + 2] = rgb & 255
      data[offset + 3] = 255
    })
    ctx.putImageData(image, 0, 0)

    return
  }
  ctx.clearRect(0, 0, GRID * scale, GRID * scale)
  pixels.forEach((c, i) => {
    if (!c) return
    ctx.fillStyle = c
    ctx.fillRect((i % GRID) * scale, Math.floor(i / GRID) * scale, scale, scale)
  })
}
