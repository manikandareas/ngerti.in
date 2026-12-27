// One clock for every moving face, so ten Bots cost one timer and stop together.
import { AlphaType, ColorType, FilterMode, MipmapMode, Skia } from '@shopify/react-native-skia'
import { AppState } from 'react-native'

import { GRID, renderPixels, samplePose } from '../../../../packages/pixel-avatar/engine'
import { resolvePixelAvatar } from '../../../../packages/pixel-avatar/recipe'

import { rgba } from './pixels'

import type { SkImage } from '@shopify/react-native-skia'

export type FaceState = 'still' | 'idle' | 'working'
export const CRISP = { filter: FilterMode.Nearest, mipmap: MipmapMode.None } as const

const FRAME_MS = 83
const painters = new Set<(now: number) => void>()
let timer: ReturnType<typeof setInterval> | undefined

let subscription: ReturnType<typeof AppState.addEventListener> | undefined

function syncClock(status: typeof AppState.currentState) {
  clearInterval(timer)
  timer = undefined
  if (status !== 'active') return
  timer = setInterval(() => {
    const now = Date.now()

    painters.forEach((painter) => painter(now))
  }, FRAME_MS)
}

export function everyFrame(paint: (now: number) => void) {
  painters.add(paint)
  if (painters.size === 1) {
    syncClock(AppState.currentState)
    subscription = AppState.addEventListener('change', syncClock)
  }

  return () => {
    painters.delete(paint)
    if (painters.size) return
    subscription?.remove()
    syncClock('background')
  }
}

const info = {
  width: GRID,
  height: GRID,
  colorType: ColorType.RGBA_8888,
  alphaType: AlphaType.Unpremul,
}

/** One frame of a Bot. `since` is when it started working; its power-up counts from there. */
export function frame(recipe: string, state: FaceState, now = 0, since = 0): SkImage | null {
  const avatar = resolvePixelAvatar(recipe)
  const phase = Array.from(avatar.seed).reduce((sum, c) => sum + c.charCodeAt(0) * 97, 0) % 3600
  const pose =
    state === 'still'
      ? samplePose('still', 0)
      : samplePose(
          avatar.animation,
          state === 'working' ? now - since : now,
          phase,
          -1,
          state === 'working',
        )

  return Skia.Image.MakeImage(info, Skia.Data.fromBytes(rgba(renderPixels(avatar, pose))), GRID * 4)
}

const stills = new Map<string, string>()

/** A still face as a PNG of exactly this many pixels, so a long list needs no canvas per row. */
export function stillFace(recipe: string, pixels: number): string {
  const key = `${recipe}|${pixels}`
  const known = stills.get(key)

  if (known) return known
  const surface = Skia.Surface.Make(pixels, pixels)
  const image = frame(recipe, 'still')

  if (!surface || !image) return ''
  surface
    .getCanvas()
    .drawImageRectOptions(
      image,
      Skia.XYWHRect(0, 0, GRID, GRID),
      Skia.XYWHRect(0, 0, pixels, pixels),
      FilterMode.Nearest,
      MipmapMode.None,
      null,
    )
  const uri = `data:image/png;base64,${surface.makeImageSnapshot().encodeToBase64()}`

  const oldest = stills.keys().next().value

  if (stills.size >= 200 && oldest !== undefined) stills.delete(oldest)
  stills.set(key, uri)

  return uri
}
