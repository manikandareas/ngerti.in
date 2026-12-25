import { useEffect } from 'react'
import { Platform, Pressable } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { haptics } from './haptics'
import { EASE_OUT } from './motion'

export function Switch({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  const at = useSharedValue(on ? 1 : 0)

  useEffect(() => {
    at.set(withTiming(on ? 1 : 0, { duration: 220, easing: EASE_OUT }))
  }, [at, on])

  const thumb = useAnimatedStyle(() => ({
    transform: [
      { translateX: at.get() * 20 },
      { scale: Platform.OS === 'android' ? 0.68 + at.get() * 0.32 : 1 },
    ],
  }))

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      hitSlop={8}
      onPress={() => {
        haptics.select()
        onChange(!on)
      }}
      className={`h-8 w-[52px] shrink-0 rounded-[16px] p-[3px] disabled:opacity-40 ${
        on ? 'bg-status-success' : 'bg-line-active'
      }`}
    >
      <Animated.View style={thumb} className="size-[26px] rounded-full bg-white" />
    </Pressable>
  )
}
