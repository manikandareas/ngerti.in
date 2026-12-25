// A Computer's screen under a magnifier that follows the pointer.
import { useEffect, useRef, useState } from 'react'
import { LogBox, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'

import { EASE_OUT } from '../../kit/motion'

import RemotePicture from './screen.dom'

import type { ScreenView } from './screen.dom'
import type { Point } from './trackpad'
import type { Remote } from './use-remote'
import type { RefObject } from 'react'
import type { SharedValue } from 'react-native-reanimated'

// Expo sends the props a second time before its web view is there. It has them from the start.
LogBox.ignoreLogs([/Unable to find the 'DomWebView' view/])

export type Size = { width: number; height: number }
export type Spot = { x: SharedValue<number>; y: SharedValue<number> }

/** Four tenths of the width in view, and never so small that text cannot be read. */
const NEARER = 2.36
const READABLE = 0.72
const BOT_MS = 700
const ZOOM_MS = 300
const RING = 30

/** Where the picture starts along one axis: in the middle, or so that the pointer is in view. */
function startOf(spot: number, picture: number, zoom: number, view: number): number {
  'worklet'
  const spare = view - picture * zoom

  return spare >= 0 ? spare / 2 : Math.min(0, Math.max(spare, view / 2 - spot * zoom))
}

export function Stage({
  remote,
  desk,
  spot,
  near,
  mine,
  clicks,
  label,
  onDesk,
}: {
  remote: RefObject<Remote | null>
  /** The Computer's screen in its own pixels, once it is known. */
  desk?: Size
  /** The pointer, in the same pixels. */
  spot: Spot
  near: boolean
  mine: boolean
  /** Counts the clicks of this phone. Each draws a ring. */
  clicks: number
  label: string
  onDesk: (size: Size) => void
}) {
  const picture = useRef<ScreenView>(null)
  const [view, setView] = useState<Size>({ width: 1, height: 1 })
  // Whether we draw the pointer: ours when the Computer leaves it to us, a Bot's once we saw it.
  const [own, setOwn] = useState(false)
  const [seen, setSeen] = useState(false)
  const reduced = useReducedMotion()
  const magnified = useSharedValue(near ? 1 : 0)
  const { width, height } = desk ?? view
  const fit = Math.min(view.width / width, view.height / height)
  const most = Math.max(fit * NEARER, READABLE)
  const { x, y } = spot

  useEffect(() => {
    magnified.set(withTiming(near ? 1 : 0, { duration: reduced ? 0 : ZOOM_MS, easing: EASE_OUT }))
  }, [magnified, near, reduced])

  // Laid out at its largest and scaled down, so that it stays sharp.
  const moved = useAnimatedStyle(() => {
    const zoom = fit + (most - fit) * magnified.get()

    return {
      transform: [
        { translateX: startOf(x.get(), width, zoom, view.width) },
        { translateY: startOf(y.get(), height, zoom, view.height) },
        { scale: zoom / most },
      ],
    }
  })
  const pointer = useAnimatedStyle(() => {
    const zoom = fit + (most - fit) * magnified.get()

    return {
      transform: [
        { translateX: startOf(x.get(), width, zoom, view.width) + x.get() * zoom },
        { translateY: startOf(y.get(), height, zoom, view.height) + y.get() * zoom },
      ],
    }
  })

  function follow(at: Point) {
    const timing = { duration: reduced ? 0 : BOT_MS, easing: EASE_OUT }

    setSeen(true)
    x.set(withTiming(at.x, timing))
    y.set(withTiming(at.y, timing))
  }

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      onLayout={({ nativeEvent: { layout } }) => setView(layout)}
      className="flex-1 overflow-hidden bg-black"
    >
      <Animated.View
        pointerEvents="none"
        style={[
          {
            width: width * most,
            height: height * most,
            transformOrigin: 'top left',
            opacity: desk ? 1 : 0,
          },
          moved,
        ]}
      >
        <RemotePicture
          ref={picture}
          onReady={async () => remote.current?.onFrame((base64) => picture.current?.frame(base64))}
          onSend={async (base64) => remote.current?.forward(base64)}
          onSize={async (wide, high) => onDesk({ width: wide, height: high })}
          onPointer={async (left, top) => {
            if (!mine) follow({ x: left, y: top })
          }}
          onOwnPointer={async () => setOwn(true)}
          onBroken={async () => remote.current?.close('lost')}
          dom={{
            scrollEnabled: false,
            contentInsetAdjustmentBehavior: 'never',
            style: { flex: 1, backgroundColor: '#000' },
          }}
        />
      </Animated.View>
      {desk && (mine ? own : seen) && (
        <Animated.View pointerEvents="none" className="absolute left-0 top-0" style={pointer}>
          {clicks > 0 && mine && <Ring key={clicks} />}
          <Svg width={20} height={24} viewBox="0 0 10 12">
            <Path fill="#fff" d="M0 0h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v2H6v3H3V9H2v1H0z" />
            <Path fill={mine ? '#2b2b2b' : '#ff826d'} d="M1 2h1v1h1v1h1v1h1v1h1v1H5v3H4V8H2v1H1z" />
          </Svg>
        </Animated.View>
      )}
    </View>
  )
}

/** Where a click landed. */
function Ring() {
  const shown = useSharedValue(1)

  useEffect(() => {
    shown.set(withTiming(0, { duration: 420, easing: EASE_OUT }))
  }, [shown])
  const style = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ scale: 1 - shown.get() * 0.7 }],
  }))

  return (
    <Animated.View
      className="absolute rounded-full border-[3px] border-accent-primary"
      style={[{ width: RING, height: RING, left: -RING / 2, top: -RING / 2 }, style]}
    />
  )
}
