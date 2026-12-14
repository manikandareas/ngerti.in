import { GRID, renderPixels, samplePose } from '../lib/pixel-avatar/engine.ts'
import type { IconConfig } from './presets.ts'

// Matches apps/desktop/scripts/generate-icons.ts & apps/desktop/assets/macos-icon-mask.svg:
// On a 1024px canvas, the macOS tile is 824px centered (inset 100px) with rx=185.
export const MAC_INSET_RATIO = 100 / 1024
export const MAC_TILE_RATIO = 824 / 1024
export const MAC_RADIUS_RATIO = 185 / 1024

/** Avatar engine pixels, or a hand-drawn sprite doubled onto the GRID for a chunkier look. */
export function iconPixels(config: IconConfig): (string | null)[] {
  if (!config.sprite) return renderPixels(config.avatar, samplePose('still', 0))
  const { rows, palette } = config.sprite
  const pixels: (string | null)[] = new Array(GRID * GRID).fill(null)

  rows.forEach((row, y) => {
    Array.from(row).forEach((ch, x) => {
      const color = palette[ch]

      if (!color || x * 2 >= GRID || y * 2 >= GRID) return
      for (let d = 0; d < 4; d++) pixels[(y * 2 + (d >> 1)) * GRID + x * 2 + (d & 1)] = color
    })
  })

  return pixels
}
