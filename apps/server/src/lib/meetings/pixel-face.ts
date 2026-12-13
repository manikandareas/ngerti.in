import { deflateSync } from 'node:zlib'
import { GRID, renderPixels, samplePose } from '../../../../../packages/pixel-avatar/engine.ts'
import { resolvePixelAvatar } from '../../../../../packages/pixel-avatar/recipe.ts'

/** Encode the same still sprite as a tiny RGB PNG before Bun's native JPEG conversion. */
export async function pixelFaceJpeg(value: string): Promise<string> {
  const pixels = renderPixels(resolvePixelAvatar(value), samplePose('still', 0))
  const rows = Buffer.alloc(GRID * (1 + GRID * 3))

  pixels.forEach((pixel, i) => {
    const offset = Math.floor(i / GRID) * (1 + GRID * 3) + 1 + (i % GRID) * 3

    rows.writeUIntBE(Number.parseInt((pixel ?? '#f5f3ee').slice(1), 16), offset, 3)
  })
  const chunk = (name: string, data: Buffer) => {
    const typeAndData = Buffer.concat([Buffer.from(name), data])
    const length = Buffer.alloc(4)
    const crc = Buffer.alloc(4)

    length.writeUInt32BE(data.length)
    crc.writeUInt32BE(Bun.hash.crc32(typeAndData))

    return Buffer.concat([length, typeAndData, crc])
  }
  const header = Buffer.alloc(13)

  header.writeUInt32BE(GRID, 0)
  header.writeUInt32BE(GRID, 4)
  header[8] = 8
  header[9] = 2
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
  const jpeg = await new Bun.Image(png)
    .resize(256, 256, { filter: 'nearest' })
    .jpeg({ quality: 95 })
    .bytes()

  return Buffer.from(jpeg).toString('base64')
}
