import { expect, test } from 'bun:test'

import { BOT_AVATARS, derivedAvatar } from '@/lib/agent/bot-avatars'

import { pixelFacePng } from './pixel-face-png'

test('every face, built in or generated, is a small PNG that fits a push', () => {
  const generated = Array.from({ length: 300 }, (_, i) => derivedAvatar(`session-${String(i)}`))

  for (const avatar of [...BOT_AVATARS, ...generated]) {
    const face = pixelFacePng(avatar)

    expect(face.startsWith('data:image/png;base64,iVBOR')).toBe(true)
    expect(face.length).toBeLessThan(1_000)
  }
})

test('the PNG decodes at 192 px', async () => {
  const bytes = Buffer.from(pixelFacePng(BOT_AVATARS[0]).split(',')[1]!, 'base64')

  expect(await new Bun.Image(bytes).metadata()).toMatchObject({ width: 192, height: 192 })
  // Decoding the pixels checks the palette, data and checksums, not just the header.
  expect((await new Bun.Image(bytes).jpeg().bytes()).length).toBeGreaterThan(0)
})
