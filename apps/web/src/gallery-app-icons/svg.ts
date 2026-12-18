import { GRID } from '../lib/pixel-avatar/engine.ts'
import { getBackdropPreset } from './presets.ts'
import type { IconConfig } from './presets.ts'

import { MAC_INSET_RATIO, MAC_TILE_RATIO, MAC_RADIUS_RATIO, iconPixels } from './iconPixels.ts'

/**
 * Generates a crisp vector SVG (perfect for favicon.svg or scalable brand asset).
 */
export function renderIconSvg(config: IconConfig & { offsetX?: number }, size = 512): string {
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
  const centerX = tileX + tileSize * (0.5 + (config.offsetX ?? 0) / 100)
  const originX = centerX - boxCenterX * pixelStep
  const originY = tileY + tileSize / 2 - boxCenterY * pixelStep + (config.offsetY / 100) * tileSize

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
    const shadowRx = ((maxX - minX + 1) * pixelStep * 0.38).toFixed(2)
    const shadowRy = Math.max(2, pixelStep * 1.1).toFixed(2)

    layers.push(
      `<ellipse cx="${centerX.toFixed(2)}" cy="${shadowY}" rx="${shadowRx}" ry="${shadowRy}" fill="${backdrop.dark ? 'rgba(0,0,0,0.42)' : 'rgba(40,32,24,0.14)'}" clip-path="url(#tile-clip)"/>`,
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

  const definitions = defs.length ? `<defs>${defs.join('')}</defs>` : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${definitions}${layers.join('')}</svg>`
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
