import { GRID, renderPixels, samplePose } from '../lib/pixel-avatar/engine.ts'
import { getBackdropPreset  } from './presets.ts'
import type {IconConfig} from './presets.ts';

// Matches apps/desktop/scripts/generate-icons.ts & apps/desktop/assets/macos-icon-mask.svg:
// On a 1024px canvas, the macOS tile is 824px centered (inset 100px) with rx=185.
const MAC_INSET_RATIO = 100 / 1024
const MAC_TILE_RATIO = 824 / 1024
const MAC_RADIUS_RATIO = 185 / 1024

/** Avatar engine pixels, or a hand-drawn sprite doubled onto the GRID for a chunkier look. */
export function iconPixels(config: IconConfig): (string | null)[] {
  if (!config.sprite) return renderPixels(config.avatar, samplePose('still', 0))
  const { rows, palette } = config.sprite
  const pixels: (string | null)[] = new Array(GRID * GRID).fill(null)

  rows.forEach((row, y) => {
    ;[...row].forEach((ch, x) => {
      const color = palette[ch]

      if (!color || x * 2 >= GRID || y * 2 >= GRID) return
      for (let d = 0; d < 4; d++) pixels[(y * 2 + (d >> 1)) * GRID + x * 2 + (d & 1)] = color
    })
  })

  return pixels
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2)

  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

export type RenderIconOptions = {
  /** Override frame shape (e.g., full-bleed rounded for tiny favicons, squircle for macOS dock). */
  frameOverride?: IconConfig['frame']
  /** Include the subtle outer drop shadow on macOS squircle previews. */
  outerShadow?: boolean
}

/**
 * Renders the pixel-avatar app icon onto a square canvas at any target resolution.
 * Pixel art stays razor-sharp by snapping pixel sizes cleanly.
 */
export function renderIconToCanvas(
  canvas: HTMLCanvasElement,
  config: IconConfig,
  size: number,
  options: RenderIconOptions = {},
) {
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.clearRect(0, 0, size, size)

  const frame = options.frameOverride ?? config.frame
  const backdrop = getBackdropPreset(config.backdropId)
  const isTransparent = backdrop.bg === 'transparent' || frame === 'none'

  let tileX = 0
  let tileY = 0
  let tileSize = size
  let tileRadius = size * 0.22

  if (frame === 'squircle') {
    tileX = size * MAC_INSET_RATIO
    tileY = size * MAC_INSET_RATIO
    tileSize = size * MAC_TILE_RATIO
    tileRadius = size * MAC_RADIUS_RATIO
  } else if (frame === 'rounded') {
    tileX = 0
    tileY = 0
    tileSize = size
    tileRadius = size * 0.225
  } else if (frame === 'circle') {
    tileX = 0
    tileY = 0
    tileSize = size
    tileRadius = size / 2
  }

  // 1. Backdrop tile
  if (!isTransparent) {
    ctx.save()
    if (options.outerShadow && frame === 'squircle') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.28)'
      ctx.shadowBlur = size * 0.045
      ctx.shadowOffsetY = size * 0.02
    }
    traceRoundedRect(ctx, tileX, tileY, tileSize, tileSize, tileRadius)
    ctx.fillStyle = backdrop.bg
    ctx.fill()
    ctx.restore()

    // Clipped interior styling
    ctx.save()
    traceRoundedRect(ctx, tileX, tileY, tileSize, tileSize, tileRadius)
    ctx.clip()

    if (config.backdropStyle === 'gradient') {
      const grad = ctx.createLinearGradient(tileX, tileY, tileX, tileY + tileSize)

      grad.addColorStop(0, backdrop.bg)
      grad.addColorStop(1, backdrop.bg2)
      ctx.fillStyle = grad
      ctx.fillRect(tileX, tileY, tileSize, tileSize)
    } else if (config.backdropStyle === 'radial') {
      const cx = tileX + tileSize * 0.5
      const cy = tileY + tileSize * 0.42
      const grad = ctx.createRadialGradient(cx, cy, tileSize * 0.05, cx, cy, tileSize * 0.65)

      grad.addColorStop(0, backdrop.bg)
      grad.addColorStop(1, backdrop.bg2)
      ctx.fillStyle = grad
      ctx.fillRect(tileX, tileY, tileSize, tileSize)
    } else if (config.backdropStyle === 'grid') {
      const grad = ctx.createLinearGradient(tileX, tileY, tileX, tileY + tileSize)

      grad.addColorStop(0, backdrop.bg)
      grad.addColorStop(1, backdrop.bg2)
      ctx.fillStyle = grad
      ctx.fillRect(tileX, tileY, tileSize, tileSize)

      if (size >= 48) {
        const step = tileSize / 16

        ctx.fillStyle = backdrop.gridColor
        const dot = Math.max(1, step * 0.16)

        for (let gx = 1; gx < 16; gx++) {
          for (let gy = 1; gy < 16; gy++) {
            ctx.fillRect(
              Math.round(tileX + gx * step - dot / 2),
              Math.round(tileY + gy * step - dot / 2),
              Math.max(1, Math.round(dot)),
              Math.max(1, Math.round(dot)),
            )
          }
        }
      }
    }

    // Subtle top gloss sheen for Big Sur / Sequoia depth
    if (config.gloss && size >= 48) {
      const sheen = ctx.createLinearGradient(tileX, tileY, tileX, tileY + tileSize * 0.52)

      sheen.addColorStop(0, backdrop.dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.45)')
      sheen.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = sheen
      ctx.fillRect(tileX, tileY, tileSize, tileSize * 0.52)
    }

    ctx.restore()
  }

  // 2. Pixel avatar sprite
  const pixels = iconPixels(config)

  // Compute tight bounding box of non-empty pixels so every shape feels balanced
  let minX = GRID
  let maxX = -1
  let minY = GRID
  let maxY = -1

  for (let i = 0; i < pixels.length; i++) {
    if (!pixels[i]) continue
    const x = i % GRID
    const y = Math.floor(i / GRID)

    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const hasPixels = maxX >= minX && maxY >= minY
  const boxCenterX = hasPixels ? (minX + maxX + 1) / 2 : GRID / 2
  const boxCenterY = hasPixels ? (minY + maxY + 1) / 2 : GRID / 2

  const spriteDrawSize = tileSize * config.scale
  const pixelStep = spriteDrawSize / GRID
  const originX = tileX + tileSize / 2 - boxCenterX * pixelStep
  const originY =
    tileY + tileSize / 2 - boxCenterY * pixelStep + (config.offsetY / 100) * tileSize

  ctx.save()
  if (!isTransparent) {
    traceRoundedRect(ctx, tileX, tileY, tileSize, tileSize, tileRadius)
    ctx.clip()
  }

  // Soft ground shadow under the mascot
  if (config.shadow && !isTransparent && size >= 48 && hasPixels) {
    const shadowY = originY + (maxY + 1.15) * pixelStep
    const shadowRx = ((maxX - minX + 1) * pixelStep) * 0.38
    const shadowRy = Math.max(2, pixelStep * 1.1)

    ctx.save()
    ctx.fillStyle = backdrop.dark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(40, 32, 24, 0.14)'
    ctx.beginPath()
    ctx.ellipse(tileX + tileSize / 2, shadowY, shadowRx, shadowRy, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // Paint crisp pixel grid (integer-snapped rectangles avoid subpixel seams)
  for (let y = 0; y < GRID; y++) {
    let x = 0

    while (x < GRID) {
      const color = pixels[y * GRID + x]

      if (!color) {
        x++
        continue
      }
      let run = 1

      while (x + run < GRID && pixels[y * GRID + x + run] === color) run++

      const px0 = Math.floor(originX + x * pixelStep)
      const py0 = Math.floor(originY + y * pixelStep)
      const px1 = Math.ceil(originX + (x + run) * pixelStep)
      const py1 = Math.ceil(originY + (y + 1) * pixelStep)

      ctx.fillStyle = color
      ctx.fillRect(px0, py0, Math.max(1, px1 - px0), Math.max(1, py1 - py0))
      x += run
    }
  }

  // Subtle rim border inside the tile for crisp definition on matching wallpapers
  if (!isTransparent && size >= 48) {
    traceRoundedRect(ctx, tileX + 0.5, tileY + 0.5, tileSize - 1, tileSize - 1, tileRadius)
    ctx.strokeStyle = backdrop.dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(24, 20, 16, 0.08)'
    ctx.lineWidth = Math.max(1, size / 256)
    ctx.stroke()
  }

  ctx.restore()
}

/**
 * Generates a crisp vector SVG (perfect for favicon.svg or scalable brand asset).
 */
export function renderIconSvg(config: IconConfig, size = 512): string {
  const frame = config.frame
  const backdrop = getBackdropPreset(config.backdropId)
  const isTransparent = backdrop.bg === 'transparent' || frame === 'none'

  let tileX = 0
  let tileY = 0
  let tileSize = size
  let tileRadius = size * 0.225

  if (frame === 'squircle') {
    tileX = size * MAC_INSET_RATIO
    tileY = size * MAC_INSET_RATIO
    tileSize = size * MAC_TILE_RATIO
    tileRadius = size * MAC_RADIUS_RATIO
  } else if (frame === 'circle') {
    tileRadius = size / 2
  }

  const pixels = iconPixels(config)
  let minX = GRID
  let maxX = -1
  let minY = GRID
  let maxY = -1

  for (let i = 0; i < pixels.length; i++) {
    if (!pixels[i]) continue
    const x = i % GRID
    const y = Math.floor(i / GRID)

    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const hasPixels = maxX >= minX && maxY >= minY
  const boxCenterX = hasPixels ? (minX + maxX + 1) / 2 : GRID / 2
  const boxCenterY = hasPixels ? (minY + maxY + 1) / 2 : GRID / 2

  const spriteDrawSize = tileSize * config.scale
  const pixelStep = spriteDrawSize / GRID
  const originX = tileX + tileSize / 2 - boxCenterX * pixelStep
  const originY =
    tileY + tileSize / 2 - boxCenterY * pixelStep + (config.offsetY / 100) * tileSize

  const defs: string[] = []
  const layers: string[] = []

  if (!isTransparent) {
    defs.push(
      `<clipPath id="tile-clip"><rect x="${tileX}" y="${tileY}" width="${tileSize}" height="${tileSize}" rx="${tileRadius}"/></clipPath>`,
    )
    let fillAttr = backdrop.bg

    if (config.backdropStyle === 'gradient' || config.backdropStyle === 'grid') {
      defs.push(
        `<linearGradient id="bg-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${backdrop.bg}"/><stop offset="100%" stop-color="${backdrop.bg2}"/></linearGradient>`,
      )
      fillAttr = 'url(#bg-grad)'
    } else if (config.backdropStyle === 'radial') {
      defs.push(
        `<radialGradient id="bg-rad" cx="50%" cy="42%" r="65%"><stop offset="0%" stop-color="${backdrop.bg}"/><stop offset="100%" stop-color="${backdrop.bg2}"/></radialGradient>`,
      )
      fillAttr = 'url(#bg-rad)'
    }
    layers.push(
      `<rect x="${tileX}" y="${tileY}" width="${tileSize}" height="${tileSize}" rx="${tileRadius}" fill="${fillAttr}"/>`,
    )
    if (config.gloss) {
      defs.push(
        `<linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity="${backdrop.dark ? '0.12' : '0.45'}"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/></linearGradient>`,
      )
      layers.push(
        `<rect x="${tileX}" y="${tileY}" width="${tileSize}" height="${tileSize * 0.52}" fill="url(#gloss)" clip-path="url(#tile-clip)"/>`,
      )
    }
  }

  if (config.shadow && !isTransparent && hasPixels) {
    const shadowY = (originY + (maxY + 1.15) * pixelStep).toFixed(2)
    const shadowRx = (((maxX - minX + 1) * pixelStep) * 0.38).toFixed(2)
    const shadowRy = Math.max(2, pixelStep * 1.1).toFixed(2)

    layers.push(
      `<ellipse cx="${(tileX + tileSize / 2).toFixed(2)}" cy="${shadowY}" rx="${shadowRx}" ry="${shadowRy}" fill="${backdrop.dark ? 'rgba(0,0,0,0.42)' : 'rgba(40,32,24,0.14)'}" clip-path="url(#tile-clip)"/>`,
    )
  }

  const rects: string[] = []

  for (let y = 0; y < GRID; y++) {
    let x = 0

    while (x < GRID) {
      const color = pixels[y * GRID + x]

      if (!color) {
        x++
        continue
      }
      let run = 1

      while (x + run < GRID && pixels[y * GRID + x + run] === color) run++
      const rx = (originX + x * pixelStep).toFixed(2)
      const ry = (originY + y * pixelStep).toFixed(2)
      const rw = (run * pixelStep + 0.15).toFixed(2)
      const rh = (pixelStep + 0.15).toFixed(2)

      rects.push(`<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${color}"/>`)
      x += run
    }
  }

  const clipAttr = !isTransparent ? ' clip-path="url(#tile-clip)"' : ''

  layers.push(`<g shape-rendering="crispEdges"${clipAttr}>${rects.join('')}</g>`)

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${layers.join('')}</svg>`
}

export function renderIconDataUrl(
  config: IconConfig,
  size: number,
  options?: RenderIconOptions,
): string {
  const canvas = document.createElement('canvas')

  renderIconToCanvas(canvas, config, size, options)

  return canvas.toDataURL('image/png')
}

export function downloadIconPng(
  config: IconConfig,
  size: number,
  filename: string,
  options?: RenderIconOptions,
) {
  const canvas = document.createElement('canvas')

  renderIconToCanvas(canvas, config, size, options)
  canvas.toBlob((blob) => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, 'image/png')
}

export function downloadIconSvg(config: IconConfig, filename: string) {
  const svg = renderIconSvg(config, 512)
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
