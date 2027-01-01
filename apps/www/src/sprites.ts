import { GRID } from '../../../packages/pixel-avatar/engine.ts'

type Pixels = (string | null)[]

/** An egg standing where a pixel avatar stands. `tilt` sways its top by whole pixels. */
export function eggPixels(tilt = 0, cracked = false): Pixels {
  const pixels: Pixels = new Array(GRID * GRID).fill(null)
  for (let y = 11; y < 28; y++) {
    const v = (y + 0.5 - 19.5) / 8.5
    const half = 7.2 * Math.sqrt(1 - v * v) * (1 + 0.13 * v)
    const sway = Math.round((tilt * (1 - v)) / 2)
    for (let x = 0; x < GRID; x++) {
      const u = (x + 0.5 - 16) / half
      if (Math.abs(u) > 1) continue
      let color = u > 0.62 || v > 0.74 ? '#e6c9a0' : u < -0.35 && v < -0.2 ? '#fffdf5' : '#fff1d6'
      const spot = (cx: number, cy: number, r: number) => (x - cx) ** 2 + (y - cy) ** 2 <= r
      if (spot(13, 21, 2)) color = '#ff963f'
      if (spot(18, 16, 2)) color = '#af77e4'
      if (spot(19, 23, 1)) color = '#57d69f'
      if (cracked && y === 18 + [0, 1, 0, -1][x % 4]!) color = '#7a5945'
      pixels[y * GRID + x + sway] = color
    }
  }
  return pixels
}

/** Merge adjacent pixels on each row into a single rectangle per color run. */
export function spritePaths(pixels: Pixels): string {
  const paths = new Map<string, string>()
  for (let i = 0; i < pixels.length; i++) {
    const color = pixels[i]
    if (!color) continue
    const x = i % GRID
    const y = Math.floor(i / GRID)
    let width = 1
    while (x + width < GRID && pixels[i + width] === color) width++
    paths.set(color, `${paths.get(color) ?? ''}M${x} ${y}h${width}v1h-${width}z`)
    i += width - 1
  }
  return Array.from(paths, ([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('')
}

/** A stepped volcano path: steep under the crater, flattening toward its foot at `foot`, filled down to `bottom`. */
export function volcano(cx: number, top: number, rim: number, spread: number, foot: number, bottom: number) {
  const right = [[cx + rim, top]]
  for (let y = top + 2; y <= foot; y += 2) {
    const half = Math.round(rim + spread * ((y - top) / (foot - top)) ** 1.8)
    right.push([right.at(-1)![0], y], [cx + half, y])
  }
  right.push([right.at(-1)![0], bottom])
  const left = right.map(([x, y]) => [2 * cx - x, y]).reverse()
  return 'M' + [...right, ...left].map(([x, y]) => `${x} ${y}`).join('L') + 'z'
}
