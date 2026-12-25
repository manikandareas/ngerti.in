import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Alert, Pressable } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { copy } from '../copy'

import { haptics } from './haptics'
import { EASE_OUT } from './motion'
import { T } from './text'

export const HOLD_MS = 1100

/** Fills while held. For what cannot be undone: a slip of the thumb must not be enough. */
export function HoldButton({
  children,
  onDone,
  className = 'flex-1',
}: {
  children: string
  onDone: () => void
  className?: string
}) {
  const [held, setHeld] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const filled = useSharedValue(0)
  const fill = useAnimatedStyle(() => ({ width: `${filled.get() * 100}%` }))

  useEffect(() => () => clearTimeout(timer.current), [])

  const stop = () => {
    clearTimeout(timer.current)
    setHeld(false)
    filled.set(withTiming(0, { duration: 180, easing: EASE_OUT }))
  }
  const begin = () => {
    setHeld(true)
    haptics.select()
    filled.set(withTiming(1, { duration: HOLD_MS, easing: Easing.linear }))
    timer.current = setTimeout(() => {
      stop()
      haptics.warning()
      onDone()
    }, HOLD_MS)
  }
  // VoiceOver and TalkBack cannot hold a button, so they are asked a second time instead.
  const confirm = async () => {
    if (!(await AccessibilityInfo.isScreenReaderEnabled())) return
    Alert.alert(children, undefined, [
      { text: copy().common.cancel, style: 'cancel' },
      { text: copy().common.yes, style: 'destructive', onPress: onDone },
    ])
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={children}
      onPressIn={begin}
      onPressOut={stop}
      onPress={() => void confirm()}
      pressRetentionOffset={24}
      className={`min-h-[52px] items-center justify-center overflow-hidden bg-status-danger/16 px-2 ios:rounded-[16px] android:rounded-full ${className}`}
    >
      <Animated.View style={fill} className="absolute inset-y-0 left-0 bg-status-danger" />
      <T
        numberOfLines={1}
        adjustsFontSizeToFit
        className={`font-semibold ${held ? 'text-inverse' : 'text-status-danger'}`}
      >
        {children}
      </T>
    </Pressable>
  )
}
