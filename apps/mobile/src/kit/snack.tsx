import { useEffect, useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, {
  FadeOutDown,
  SlideInDown,
  useAnimatedStyle,
  useReducedMotion,
  FadeIn,
} from 'react-native-reanimated'

import { copy } from '../copy'

import { useInsets } from './insets'
import { FADE_MS } from './motion'
import { Press } from './press'
import { T } from './text'

export const SNACK_MS = 3600

type Note = {
  text: string
  undo?: () => void
  /** Opens what the line is about. */
  see?: () => void
}
type Message = Note & { key: number }

let current: Message | null = null
let serial = 0
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
const set = (next: Message | null) => {
  current = next
  listeners.forEach((listener) => listener())
}

/** One line about what just happened. The newest replaces the one before it. */
export const snack = {
  show(note: Note) {
    clearTimeout(timer)
    set({ ...note, key: ++serial })
    timer = setTimeout(() => set(null), SNACK_MS)
  },
  hide() {
    clearTimeout(timer)
    set(null)
  },
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** Drawn once, above every page. `overTabs` keeps it clear of the tab bar. */
export function SnackHost({ overTabs }: { overTabs: boolean }) {
  const message = useSyncExternalStore(subscribe, () => current)
  const act = message?.undo ?? message?.see
  const { bottom, tabs } = useInsets()
  const reduced = useReducedMotion()
  const keyboard = useReanimatedKeyboardAnimation()
  // An open keyboard covers the space at the bottom, so it takes the place of that space.
  const lifted = useAnimatedStyle(() => ({
    transform: [{ translateY: keyboard.height.get() + bottom * keyboard.progress.get() }],
  }))

  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message.text)
  }, [message])

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[{ bottom: overTabs ? tabs + 4 : bottom + 84 }, lifted]}
      className="absolute inset-x-4 items-center"
    >
      {message && (
        <Animated.View
          key={message.key}
          entering={
            reduced
              ? FadeIn.duration(FADE_MS)
              : SlideInDown.duration(260).withInitialValues({ originY: 60 })
          }
          exiting={reduced ? undefined : FadeOutDown.duration(180)}
          className="min-h-[52px] flex-row items-center gap-2 rounded-[18px] bg-[#2b2933] pl-5 pr-2 shadow-[0_8px_28px_rgba(0,0,0,0.28)]"
        >
          <T className="shrink py-3 pr-2 text-[15px] leading-snug text-white">{message.text}</T>
          {act && (
            <Press
              onPress={() => {
                act()
                snack.hide()
              }}
              className="min-h-11 justify-center rounded-[12px] px-3"
            >
              <T className="text-[15px] font-semibold text-accent-primary">
                {message.undo ? copy().common.undo : copy().common.see}
              </T>
            </Press>
          )}
        </Animated.View>
      )}
    </Animated.View>
  )
}
