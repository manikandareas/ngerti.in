import {
  randomPixelAvatar,
  pixelShapes,
  pixelFaces,
  pixelAnimations,
  pixelAccessories,
  renderPixels,
  samplePose,
  GRID,
} from './engine.ts'
import { avatarColors } from './palette.ts'
import type { PixelAvatar } from './engine.ts'

// A versioned recipe in the existing avatar string field. No database migration is needed.
export function encodePixelAvatar(avatar: PixelAvatar): string {
  return [
    'pixel-v1',
    avatar.seed,
    avatar.shape,
    avatar.color,
    avatar.face,
    avatar.animation,
    avatar.accessory,
    Number(avatar.blush),
    Number(avatar.outline),
  ].join(':')
}

export function parsePixelAvatar(value: unknown): PixelAvatar | null {
  if (typeof value !== 'string' || value.length > 256) return null
  const [version, seed, shape, color, face, animation, accessory, blush, outline, ...extra] =
    value.split(':')
  if (
    version !== 'pixel-v1' ||
    extra.length ||
    !seed ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(seed) ||
    !shape ||
    !Object.hasOwn(pixelShapes, shape) ||
    !color ||
    !Object.hasOwn(avatarColors, color) ||
    !face ||
    !Object.hasOwn(pixelFaces, face) ||
    !animation ||
    !Object.hasOwn(pixelAnimations, animation) ||
    !accessory ||
    !Object.hasOwn(pixelAccessories, accessory) ||
    (blush !== '0' && blush !== '1') ||
    (outline !== '0' && outline !== '1')
  )
    return null
  return {
    ...randomPixelAvatar(seed),
    shape: shape as PixelAvatar['shape'],
    color: color as PixelAvatar['color'],
    face: face as PixelAvatar['face'],
    animation: animation as PixelAvatar['animation'],
    accessory: accessory as PixelAvatar['accessory'],
    blush: blush === '1',
    outline: outline === '1',
  }
}

// Existing catalog names are stable seeds, rather than references to vector files.
export function resolvePixelAvatar(value: string): PixelAvatar {
  return parsePixelAvatar(value) ?? randomPixelAvatar(value.replace(/\.svg$/, ''))
}

export function renderPixelSvg(avatar: PixelAvatar): string {
  const pixels = renderPixels(avatar, samplePose('still', 0))
  const rects: string[] = []
  for (let i = 0; i < pixels.length;) {
    const color = pixels[i]
    const x = i % GRID
    let width = 1
    while (x + width < GRID && pixels[i + width] === color) width++
    if (color)
      rects.push(
        `<rect x="${x}" y="${Math.floor(i / GRID)}" width="${width}" height="1" fill="${color}"/>`,
      )
    i += width
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}" shape-rendering="crispEdges">${rects.join('')}</svg>`
}
