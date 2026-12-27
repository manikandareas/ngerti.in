import { Pressable } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { haptics } from './haptics'
import { EASE_OUT } from './motion'

import type { PressableProps, StyleProp, ViewStyle } from 'react-native'

const Surface = Animated.createAnimatedComponent(Pressable)
const TIMING = { duration: 110, easing: EASE_OUT }

export type PressProps = Omit<PressableProps, 'style' | 'children'> & {
  children?: React.ReactNode
  style?: StyleProp<ViewStyle>
  /** Rows stay still and tint instead: a full-width shrink looks like a fault. */
  still?: boolean
  haptic?: boolean
}

export function Press({ still, haptic, onPress, ...props }: PressProps) {
  const Component = still ? Pressable : ScalingPress

  return (
    <Component
      accessibilityRole="button"
      {...props}
      onPress={
        haptic && onPress
          ? (event) => {
              haptics.select()
              onPress(event)
            }
          : onPress
      }
    />
  )
}

function ScalingPress({ style, onPressIn, onPressOut, ...props }: PressProps) {
  const scale = useSharedValue(1)
  const shrink = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }))

  return (
    <Surface
      {...props}
      style={[style, shrink]}
      onPressIn={(event) => {
        scale.set(withTiming(0.97, TIMING))
        onPressIn?.(event)
      }}
      onPressOut={(event) => {
        scale.set(withTiming(1, TIMING))
        onPressOut?.(event)
      }}
    />
  )
}
