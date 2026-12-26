import { crc32, deflateSync } from 'node:zlib'

import { GRID, renderPixels, samplePose } from '../../../../../packages/pixel-avatar/engine.ts'
import { resolvePixelAvatar } from '../../../../../packages/pixel-avatar/recipe.ts'

// SwiftUI smooths small images, so the pixels are enlarged here: 192 px covers 56 pt at 3x.
const SCALE = 6
const SIZE = GRID * SCALE

function chunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name), data])
  const out = Buffer.alloc(body.length + 8)

  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)

  return out
}

/** A still face as a palette PNG in a data URI, small enough to travel inside a push. */
export function pixelFacePng(avatar: string): string {
  const pixels = renderPixels(resolvePixelAvatar(avatar), samplePose('still', 0))
  const palette = [...new Set(pixels)]
  // Each row starts with a zero byte: PNG filter "none".
  const rows = Buffer.alloc(SIZE * (SIZE + 1))

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      rows[y * (SIZE + 1) + 1 + x] = palette.indexOf(
        pixels[Math.floor(y / SCALE) * GRID + Math.floor(x / SCALE)] ?? null,
      )
    }
  }
  const header = Buffer.alloc(13)

  header.writeUInt32BE(SIZE, 0)
  header.writeUInt32BE(SIZE, 4)
  header.set([8, 3], 8) // 8 bits per pixel, palette color
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('PLTE', Buffer.from(palette.map((c) => (c ?? '#000000').slice(1)).join(''), 'hex')),
    chunk('tRNS', Buffer.from(palette.map((c) => (c ? 255 : 0)))),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])

  return `data:image/png;base64,${png.toString('base64')}`
}
