import { Canvas, Image as Drawing } from '@shopify/react-native-skia'
import { useIsFocused } from 'expo-router'
import { useEffect } from 'react'
import { AppState, Image, PixelRatio, View } from 'react-native'
import { useReducedMotion, useSharedValue } from 'react-native-reanimated'

import { CRISP, everyFrame, frame, stillFace } from './face-frames'

import type { FaceState } from './face-frames'
import type { SkImage } from '@shopify/react-native-skia'

export type { FaceState }

/** `avatar` is a pixel recipe or catalog name, `photo` an uploaded picture that replaces it. */
export type FaceOf = { avatar: string; background?: string | null; photo?: string }

/** The Bot itself, without its round background: for the office and the Bot page. */
export function Sprite({
  avatar,
  photo,
  size,
  state = 'still',
  dark = false,
}: {
  avatar: string
  /** Takes the place of the drawing, and does not move. */
  photo?: string
  size: number
  state?: FaceState
  /** In a room with the lights off. */
  dark?: boolean
}) {
  const reduced = useReducedMotion()
  const focused = useIsFocused()

  if (photo)
    return (
      <View className="overflow-hidden rounded-full bg-black">
        <Image
          source={{ uri: photo }}
          accessibilityIgnoresInvertColors
          style={{ width: size, height: size, opacity: dark ? 0.45 : 1 }}
        />
      </View>
    )
  if (state === 'still' || reduced || !focused) {
    const still = {
      source: {
        uri: stillFace(avatar, Math.round(PixelRatio.getPixelSizeForLayoutSize(size))),
      },
      fadeDuration: 0,
      accessibilityIgnoresInvertColors: true,
    }

    return (
      <View>
        <Image {...still} style={{ width: size, height: size }} />
        {/* Its own black shape. A brightness filter on iOS also darkens the empty pixels around it. */}
        {dark && (
          <Image
            {...still}
            tintColor="#000"
            style={{ position: 'absolute', width: size, height: size, opacity: 0.55 }}
          />
        )}
      </View>
    )
  }

  return <MovingSprite avatar={avatar} size={size} state={state} />
}

function MovingSprite({ avatar, size, state }: { avatar: string; size: number; state: FaceState }) {
  const image = useSharedValue<SkImage | null>(null)

  useEffect(() => {
    const since = Date.now()
    // The canvas may still draw the last two images, so each lives a little longer than its frame.
    const shown: SkImage[] = []
    const paint = (now: number) => {
      if (AppState.currentState !== 'active' && shown.length) return
      const next = frame(avatar, state, now, since)

      if (!next) return
      image.set(next)
      shown.push(next)
      if (shown.length > 4) shown.shift()?.dispose()
    }

    paint(since)

    return everyFrame(paint)
  }, [avatar, image, state])

  return (
    <Canvas style={{ width: size, height: size }} pointerEvents="none">
      <Drawing image={image} x={0} y={0} width={size} height={size} fit="fill" sampling={CRISP} />
    </Canvas>
  )
}

const TINTS: Record<string, string> = {
  sand: 'bg-avatar-sand',
  peach: 'bg-avatar-peach',
  rose: 'bg-avatar-rose',
  lilac: 'bg-avatar-lilac',
  sky: 'bg-avatar-sky',
  mint: 'bg-avatar-mint',
  sage: 'bg-avatar-sage',
  slate: 'bg-avatar-slate',
}

export function Face({
  of,
  size = 48,
  state = 'still',
  className = '',
}: {
  of: FaceOf
  size?: number
  state?: FaceState
  className?: string
}) {
  // 'none' and a tint this version does not know keep no background, as on the web.
  const tint = (of.background && TINTS[of.background]) ?? ''

  return (
    <View
      style={{ width: size, height: size }}
      className={`shrink-0 items-center justify-center overflow-hidden rounded-full ${of.photo ? '' : tint} ${className}`}
    >
      <Sprite avatar={of.avatar} photo={of.photo} size={size} state={state} />
    </View>
  )
}

/** Two faces overlapping, for a group chat. */
export function Faces({ of, size = 48 }: { of: FaceOf[]; size?: number }) {
  const small = Math.round(size * 0.68)
  const [first, second] = of

  if (!first) return <View style={{ width: size, height: size }} />
  if (!second) return <Face of={first} size={size} />

  return (
    <View style={{ width: size, height: size }} className="shrink-0">
      <Face of={first} size={small} className="absolute left-0 top-0" />
      <View className="absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-surface-canvas">
        <Face of={second} size={small} />
      </View>
    </View>
  )
}
