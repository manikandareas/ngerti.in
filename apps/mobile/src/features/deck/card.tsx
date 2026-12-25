// The card in front follows the thumb. How far it went decides, and only what the card allows.
import { useEffect, useImperativeHandle, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { haptics } from '../../kit/haptics'
import { EASE_OUT, SPRING } from '../../kit/motion'
import { T } from '../../kit/text'

import type { ReactNode, Ref } from 'react'
import type { SharedValue } from 'react-native-reanimated'

const PAST = 120
const PAST_UP = 130
const SIDEWAYS = 110
const LEAVE = { duration: 320, easing: EASE_OUT }

export type Way = 'approve' | 'deny' | 'snooze'
export type CardHandle = { leave: (way: Way, then: () => void) => void }

const AWAY = { approve: [520, 0, 16], deny: [-520, 0, -16], snooze: [0, -760, 0] } as const

export function Card({
  ref,
  depth,
  allowed,
  locked,
  stamps,
  onSwipe,
  onRefuse,
  children,
}: {
  ref?: Ref<CardHandle>
  /** 0 is in front. */
  depth: number
  allowed: Record<Way, boolean>
  /** No answer can be given now, for example without a connection. */
  locked: boolean
  stamps: Record<Way, string>
  onSwipe: (way: Way) => void
  /** Pulled far enough, but this card needs its button. */
  onRefuse: () => void
  children: ReactNode
}) {
  const reduced = useReducedMotion()
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const turn = useSharedValue(0)
  const level = useSharedValue(depth + 1)
  const past = useSharedValue<Way | ''>('')
  const [room, setRoom] = useState(0)
  const [size, setSize] = useState(0)
  const scrolls = size > room + 1

  useEffect(() => {
    level.set(reduced ? depth : withSpring(depth, SPRING))
  }, [depth, level, reduced])

  useImperativeHandle(ref, () => ({
    leave(way, then) {
      if (reduced) return then()
      const [toX, toY, angle] = AWAY[way]

      turn.set(withTiming(angle, LEAVE))
      y.set(withTiming(toY, LEAVE))
      x.set(withTiming(toX, LEAVE, () => scheduleOnRN(then)))
    },
  }))

  const pan = usePanGesture({
    enabled: depth === 0 && !locked,
    activeOffsetX: [-12, 12],
    // A long card scrolls instead; putting it off then takes the button.
    activeOffsetY: allowed.snooze && !scrolls ? [-12, 1000] : undefined,
    onUpdate: ({ translationX, translationY }) => {
      x.set(translationX * 0.85)
      y.set(translationY * (translationY < 0 && allowed.snooze ? 0.85 : 0.15))
      const now =
        allowed.snooze && translationY < -PAST_UP && Math.abs(translationX) < SIDEWAYS
          ? 'snooze'
          : translationX > PAST
            ? 'approve'
            : translationX < -PAST
              ? 'deny'
              : ''

      if (now === past.get()) return
      past.set(now)
      scheduleOnRN(haptics.threshold)
    },
    onDeactivate: () => {
      const way = past.get()

      past.set('')
      if (way && allowed[way]) return scheduleOnRN(onSwipe, way)
      x.set(withSpring(0, SPRING))
      y.set(withSpring(0, SPRING))
      if (way) scheduleOnRN(onRefuse)
    },
  })
  const moved = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { translateY: y.get() + level.get() * 22 },
      {
        rotate: `${turn.get() + interpolate(x.get(), [-240, 240], [-9, 9], Extrapolation.CLAMP) * (turn.get() ? 0 : 1)}deg`,
      },
      { scale: 1 - level.get() * 0.05 },
    ],
  }))

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[moved, { zIndex: 5 - depth }]}
        accessibilityElementsHidden={depth > 0}
        importantForAccessibility={depth > 0 ? 'no-hide-descendants' : 'auto'}
        className="absolute inset-0 rounded-[28px] border border-line-control/70 bg-surface-raised shadow-[0_18px_40px_-20px_rgba(20,14,30,0.35)]"
      >
        <ScrollView
          scrollEnabled={scrolls}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.height)}
          onContentSizeChange={(_, height) => setSize(height)}
          contentContainerClassName="p-6"
          className="rounded-[28px]"
        >
          {children}
        </ScrollView>
        <Stamp at={x} from={[30, PAST]} className="right-5 top-[18px] bg-status-success">
          {stamps.approve}
        </Stamp>
        <Stamp at={x} from={[-PAST, -30]} flip className="left-5 top-[18px] bg-status-danger">
          {stamps.deny}
        </Stamp>
        {allowed.snooze && (
          <View pointerEvents="none" className="absolute inset-x-0 bottom-5 items-center">
            <Stamp at={y} from={[-PAST_UP, -40]} flip className="relative bg-action-primary">
              {stamps.snooze}
            </Stamp>
          </View>
        )}
      </Animated.View>
    </GestureDetector>
  )
}

function Stamp({
  at,
  from,
  flip = false,
  className,
  children,
}: {
  at: SharedValue<number>
  from: [number, number]
  /** Strongest at the start of the range instead of its end. */
  flip?: boolean
  className: string
  children: string
}) {
  const shown = useAnimatedStyle(() => ({
    opacity: interpolate(at.get() / 0.85, from, flip ? [1, 0] : [0, 1], Extrapolation.CLAMP),
  }))

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={shown}
      className={`absolute rounded-[14px] px-[18px] py-2 ${className}`}
    >
      <T className="text-[19px] font-bold text-inverse">{children}</T>
    </Animated.View>
  )
}
