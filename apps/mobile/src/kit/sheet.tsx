import { X } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native'
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { copy } from '../copy'

import { IconButton } from './buttons'
import { useInsets } from './insets'
import { EASE_OUT, FADE_MS, SPRING } from './motion'
import { T } from './text'

import type { ReactNode } from 'react'

const AWAY = 700
const LEAVE_MS = 220

export function BottomSheet({
  open,
  title,
  onClose,
  children,
  onGone,
  scroll = true,
  menu = false,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  /** It has left the screen, so the system can show something else, such as a file picker. */
  onGone?: () => void
  /** False when the content brings its own list. */
  scroll?: boolean
  menu?: boolean
}) {
  const [mounted, setMounted] = useState(open)
  const wasVisible = useRef(open)
  const reduced = useReducedMotion()
  const { top, bottom } = useInsets()
  const { height, width } = useWindowDimensions()
  const menuTop = Math.min(top + 104, height * 0.3)
  const y = useSharedValue(AWAY)
  const shade = useSharedValue(0)

  if (open && !mounted) setMounted(true)

  useEffect(() => {
    if (!mounted) return
    if (open) {
      y.set(reduced || menu ? 0 : withSpring(0, SPRING))
      shade.set(withTiming(1, { duration: reduced ? FADE_MS : 200 }))

      return
    }
    const leave = { duration: reduced ? FADE_MS : LEAVE_MS, easing: EASE_OUT }

    if (!reduced && !menu) y.set(withTiming(AWAY, leave))
    shade.set(
      withTiming(0, leave, (done) => {
        if (!done) return
        y.set(AWAY)
        scheduleOnRN(setMounted, false)
      }),
    )
  }, [mounted, open, reduced, menu, shade, y])

  // React Native emits Modal.onDismiss only on iOS. On Android the commit that
  // hides the modal has already removed it when this effect runs.
  useEffect(() => {
    const gone = wasVisible.current && !mounted

    wasVisible.current = mounted
    if (Platform.OS === 'android' && gone) onGone?.()
  }, [mounted, onGone])

  const drag = usePanGesture({
    enabled: !menu,
    onUpdate: ({ translationY }) => {
      y.set(translationY > 0 ? translationY : translationY * 0.04)
    },
    onDeactivate: ({ translationY, velocityY }) => {
      if (translationY > 110 || velocityY > 600) scheduleOnRN(onClose)
      else y.set(withSpring(0, SPRING))
    },
  })
  const moved = useAnimatedStyle(() => ({
    opacity: reduced || menu ? shade.get() : 1,
    transform: [{ translateY: menu ? 0 : y.get() }],
  }))
  const dimmed = useAnimatedStyle(() => ({ opacity: shade.get() }))

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onDismiss={Platform.OS === 'ios' ? onGone : undefined}
    >
      <GestureHandlerRootView className="flex-1">
        <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end">
          <Animated.View style={dimmed} className="absolute inset-0 bg-black/45">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy().common.close}
              onPress={onClose}
              className="flex-1"
            />
          </Animated.View>
          <Animated.View
            accessibilityViewIsModal
            onAccessibilityEscape={onClose}
            style={[
              moved,
              menu
                ? {
                    position: 'absolute',
                    top: menuTop,
                    right: 16,
                    width: Math.min(292, width - 32),
                    maxHeight: height - menuTop - bottom - 12,
                    paddingBottom: 10,
                  }
                : { maxHeight: height * 0.88, paddingBottom: bottom + 8 },
            ]}
            className={`border border-line-control/60 bg-surface-sheet shadow-[0_-8px_40px_rgba(0,0,0,0.07)] ${menu ? 'rounded-[24px]' : 'rounded-t-[30px]'}`}
          >
            <GestureDetector gesture={drag}>
              <View className="px-5 pb-3 pt-3">
                {!menu && (
                  <View className="mb-2 h-1 w-9 self-center rounded-full bg-line-control" />
                )}
                <View className="flex-row items-center gap-2">
                  <T
                    accessibilityRole="header"
                    className={`flex-1 font-semibold tracking-[-0.5px] ${menu ? 'text-[17px]' : 'text-[20px]'}`}
                  >
                    {title}
                  </T>
                  <IconButton
                    icon={X}
                    onPress={onClose}
                    label={copy().common.close}
                    hitSlop={6}
                    style={{ width: 34, height: 34 }}
                    tone="text-secondary"
                    className="bg-surface-sunken"
                  />
                </View>
              </View>
            </GestureDetector>
            {scroll ? (
              <ScrollView
                bounces={false}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                className="shrink"
              >
                {children}
              </ScrollView>
            ) : (
              children
            )}
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  )
}
