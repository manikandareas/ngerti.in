import { useMemo } from 'react'
import { View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { haptics } from './haptics'
import { Icon } from './icon'
import { SPRING } from './motion'
import { Press } from './press'
import { RowActions } from './row-actions'
import { T } from './text'

import type { LucideIcon } from './icon'
import type { ReactNode } from 'react'

const WIDTH = 92
const OPENS = 46
const RUNS = 190

/** A row that slides left to show its action; a long pull runs it straight away. */
export function SwipeRow({
  action,
  icon,
  tone = 'neutral',
  onAction,
  children,
}: {
  action: string
  icon: LucideIcon
  tone?: 'neutral' | 'danger'
  onAction: () => void
  children: ReactNode
}) {
  const x = useSharedValue(0)
  const from = useSharedValue(0)
  const armed = useSharedValue(false)
  const offer = useMemo(() => ({ label: action, run: onAction }), [action, onAction])

  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-10, 10],
    onActivate: () => {
      from.set(x.get())
    },
    onUpdate: ({ translationX }) => {
      const pulled = Math.min(0, from.get() + translationX)

      x.set(pulled < -WIDTH ? -WIDTH + (pulled + WIDTH) * 0.5 : pulled)
      const past = pulled < -RUNS

      if (past !== armed.get()) {
        armed.set(past)
        scheduleOnRN(haptics.threshold)
      }
    },
    onDeactivate: () => {
      const runs = armed.get()

      armed.set(false)
      x.set(withSpring(!runs && x.get() < -OPENS ? -WIDTH : 0, SPRING))
      if (runs) scheduleOnRN(onAction)
    },
  })
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }))
  const shown = useAnimatedStyle(() => ({ opacity: x.get() < -2 ? 1 : 0 }))
  const danger = tone === 'danger'

  return (
    <RowActions value={offer}>
      <View className="overflow-hidden">
        <Animated.View
          style={shown}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute inset-y-0 right-0 w-[92px]"
        >
          <Press
            still
            onPress={() => {
              x.set(withSpring(0, SPRING))
              onAction()
            }}
            className={`flex-1 items-center justify-center gap-1 ${
              danger ? 'bg-status-danger' : 'bg-line-control'
            }`}
          >
            <Icon of={icon} size={20} className={danger ? 'text-inverse' : 'text-primary'} />
            <T className={`text-[13px] font-medium ${danger ? 'text-inverse' : ''}`}>{action}</T>
          </Press>
        </Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View style={slide} className="bg-surface-canvas">
            {children}
          </Animated.View>
        </GestureDetector>
      </View>
    </RowActions>
  )
}
