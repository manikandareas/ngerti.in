import { Canvas, Group, Path } from '@shopify/react-native-skia'
import { useEffect } from 'react'
import { PixelRatio } from 'react-native'
import { useDerivedValue, useReducedMotion, useSharedValue } from 'react-native-reanimated'
import { useUniwind } from 'uniwind'

import { everyFrame } from '../../kit/face-frames'

import { inks, pathOf } from './scene'

import type { Part } from './scene'

const BLINK_MS = 800
// How far and how fast each cloud moves, one grid step at a time.
const DRIFT_STEPS = 12
const DRIFT_MS = 26_000
const SLOW_MS = 40_000

/** 0 → steps → 0, in whole steps, once every two periods. */
function sway(now: number, period: number): number {
  const at = (now % (2 * period)) / period

  return Math.floor((at < 1 ? at : 2 - at) * DRIFT_STEPS)
}

/** Boxes on a pixel grid, scaled to whole device pixels so every edge stays sharp. */
export function PixelArt({
  parts,
  width,
  height,
  grid,
  moving,
}: {
  parts: readonly Part[]
  width: number
  height: number
  /** Width and height of the drawing in its own pixels. It is anchored bottom centre. */
  grid: readonly [number, number]
  moving: boolean
}) {
  const { theme } = useUniwind()
  const when = theme === 'light' ? 'day' : 'night'
  const reduced = useReducedMotion()
  const led = useSharedValue(1)
  const late = useSharedValue(1)
  const drift = useSharedValue(0)
  const slow = useSharedValue(DRIFT_STEPS)
  const drifting = useDerivedValue(() => [{ translateX: drift.get() }])
  const slowing = useDerivedValue(() => [{ translateX: slow.get() }])
  const runs = moving && !reduced && parts.some((part) => part.moves)

  useEffect(() => {
    if (!runs) return

    return everyFrame((now) => {
      led.set(Math.floor(now / BLINK_MS) % 2 ? 0.25 : 1)
      late.set(Math.floor((now + 700) / BLINK_MS) % 2 ? 0.25 : 1)
      drift.set(sway(now, DRIFT_MS))
      slow.set(DRIFT_STEPS - sway(now, SLOW_MS))
    })
  }, [drift, late, led, runs, slow])

  const density = PixelRatio.get()
  const scale = Math.ceil(Math.max(width / grid[0], height / grid[1]) * density) / density
  const place = [
    { translateX: Math.round(((width - grid[0] * scale) / 2) * density) / density },
    { translateY: height - grid[1] * scale },
    { scale },
  ]

  return (
    <Canvas style={{ width, height }} pointerEvents="none">
      <Group transform={place}>
        {parts.map(({ color, boxes, when: only, moves }, i) => {
          if (only && only !== when) return null
          const ink = color.startsWith('#') ? color : inks[when][color as keyof typeof inks.day]
          const path = (
            <Path
              key={i}
              path={pathOf(boxes)}
              color={ink}
              antiAlias={false}
              opacity={moves === 'led' ? led : moves === 'late' ? late : 1}
            />
          )

          if (moves !== 'drift' && moves !== 'slow') return path

          return (
            <Group key={i} transform={moves === 'drift' ? drifting : slowing}>
              {path}
            </Group>
          )
        })}
      </Group>
    </Canvas>
  )
}
