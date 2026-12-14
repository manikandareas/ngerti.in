import type { CuratedIconPreset, IconConfig, PixelSprite } from './presets.ts'

// Hand-drawn 16×16 sprites, independent of the pixel-avatar engine.
// Each char is one chunky pixel; '.' (or any char missing from the palette) is transparent.

export const INK = '#2b211c'
export const BLUSH = '#ff8fa3'

export function spritePreset(
  id: string,
  title: string,
  tagline: string,
  badge: string,
  sprite: PixelSprite,
  backdropId: string,
  backdropStyle: IconConfig['backdropStyle'],
  scale = 0.72,
): CuratedIconPreset {
  return {
    id,
    title,
    tagline,
    badge,
    config: {
      // Avatar is only a fallback for name/editor controls; the sprite is what renders.
      avatar: {
        name: title,
        seed: id,
        shape: 'round',
        color: 'mint',
        face: 'happy',
        animation: 'idle',
        accessory: 'none',
        blush: true,
        outline: true,
      },
      sprite,
      backdropId,
      backdropStyle,
      frame: 'squircle',
      scale,
      offsetY: 1,
      shadow: true,
      gloss: true,
    },
  }
}
